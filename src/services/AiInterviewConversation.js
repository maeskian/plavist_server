import {
  geminiChatCompletion,
  JSON_ONLY_SYSTEM_INSTRUCTION,
  VERTEX_ANALYSIS_MODEL,
  VERTEX_FAST_MODEL,
  convertTextToSpeech,
} from "./vertexGemini.service.js";
import {
  INTERVIEW_LLM_SCORING,
  INTERVIEW_POLISH_SPOKEN,
} from "../config/vertexModels.config.js";
import { safeJsonParse } from "../utils/safeJsonParse.utils.js";
import { heuristicEvaluateAnswer } from "../utils/heuristicAnswerScore.utils.js";
import {
  parseInterviewState,
  resolveInterviewAction,
  isDuplicateQuestion,
  extractAskedQuestionsForDedup,
  extractMainQuestionTexts,
} from "../utils/interviewState.utils.js";
import {
  getPromptEndMessage,
  getSkipAcknowledgment,
  getFallbackInterviewQuestion,
} from "../config/interviewQuestionBank.js";
import {
  WORLD_CLASS_INTERVIEWER_SYSTEM,
  getInterviewDifficultyProfile,
  getQuestionFocusHint,
  formatCandidateContext,
} from "../config/interviewPrompts.config.js";

/** Injected into spoken-line prompts so Gemini TTS can use markup tags */
const SPOKEN_AUDIO_TAGS_INSTRUCTION = `The "content" string is read aloud by text-to-speech. Include 1–3 natural inline audio tags where helpful, e.g. [short pause], [enthusiasm], [curiosity], [interest], [slow]. Keep tags inside the spoken text only; JSON must stay valid.`;

const MAX_QUESTION_REGENERATION_ATTEMPTS = 3;
const DUPLICATE_QUESTION_THRESHOLD = 0.42;

async function interviewGeminiChat(params) {
  return geminiChatCompletion({
    ...params,
    model: params.model || VERTEX_FAST_MODEL,
  });
}

function sanitizeSpokenContent(text) {
  let content = String(text || "").trim();
  const scorePatterns = [
    /\b(relevance|depth|clarity|overall)\s*(score)?\s*[:=]?\s*\d+(\s*\/\s*10)?/gi,
    /\bscored\s+\d+/gi,
    /\byour\s+(last\s+)?answer\s+(scored|received|got)\b/gi,
    /\bit\s+seems\s+like\s+you'?re\s+struggling\b/gi,
    /\byou'?re\s+having\s+trouble\s+articulating\b/gi,
    /\bunfortunately\b/gi,
  ];
  for (const pattern of scorePatterns) {
    content = content.replace(pattern, "").trim();
  }
  return content.replace(/\s{2,}/g, " ").trim();
}

const interviewTypeLabel = (interviewType) => {
  if (interviewType === "general") return "general behavioral interview";
  if (interviewType === "skill_based") return "skills and experience interview";
  return "job-specific interview";
};

const buildInterviewContextBlock = ({
  interviewType,
  jobTitle,
  jobDescription,
  experienceLevel,
  skills,
  candidateContext,
  companyName,
}) => {
  const difficulty = getInterviewDifficultyProfile(
    interviewType,
    experienceLevel,
  );
  const profileBlock = formatCandidateContext(candidateContext || { skills });

  const jobBlock =
    interviewType === "job_specific"
      ? `Job title: ${jobTitle || "Not specified"}
Job description: ${jobDescription || "Not specified"}
Required experience: ${experienceLevel || "Not specified"}
Required skills: ${Array.isArray(skills) && skills.length ? skills.join(", ") : "Not specified"}`
      : "";

  return `Interview type: ${interviewTypeLabel(interviewType)}
Company: ${companyName || "Plavist"}
Difficulty profile: ${difficulty.label} (${difficulty.rigor})
${difficulty.description}

Candidate profile:
${profileBlock}
${jobBlock ? `\nRole context:\n${jobBlock}` : ""}`;
};

/**
 * Evaluate the candidate's last answer only (scores + brief note). No flow decisions here.
 */
export const scoreCandidateAnswer = async ({
  lastQuestion,
  candidateAnswer,
  interviewType,
}) => {
  if (!INTERVIEW_LLM_SCORING) {
    return heuristicEvaluateAnswer(candidateAnswer);
  }
  return evaluateCandidateAnswerWithLlm({
    lastQuestion,
    candidateAnswer,
    interviewType,
  });
};

const evaluateCandidateAnswerWithLlm = async ({
  lastQuestion,
  candidateAnswer,
  interviewType,
}) => {
  const prompt = `You are scoring a spoken interview answer. Return ONLY JSON.

Interview type: ${interviewTypeLabel(interviewType)}
Question asked: ${lastQuestion}
Candidate answer: ${candidateAnswer}

Score 0-10 for:
- relevance: does it address the question?
- depth: specific examples and detail (0 if gibberish/greeting only/profane with no substance)
- clarity: understandable structure
- overall: holistic quality

If the answer is only a greeting, nonsense, or asks to skip, overall must be <= 3.

JSON only:
{"relevance":number,"depth":number,"clarity":number,"overall":number}`;

  try {
    const response = await interviewGeminiChat({
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `${JSON_ONLY_SYSTEM_INSTRUCTION} Return four numeric fields: relevance, depth, clarity, overall.`,
        },
        { role: "user", content: prompt },
      ],
      temperature: 0.2,
      max_tokens: 120,
    });

    const data = safeJsonParse(response.choices[0].message.content);
    return {
      relevance: Math.min(10, Math.max(0, Number(data.relevance) || 5)),
      depth: Math.min(10, Math.max(0, Number(data.depth) || 5)),
      clarity: Math.min(10, Math.max(0, Number(data.clarity) || 5)),
      overall: Math.min(10, Math.max(0, Number(data.overall) || 5)),
    };
  } catch (err) {
    console.error("[evaluateCandidateAnswer]", err.message);
    return heuristicEvaluateAnswer(candidateAnswer);
  }
};

/**
 * Build follow-up question on current topic only.
 */
const buildFollowUpQuestion = async ({
  currentQuestion,
  candidateAnswer,
  candidateName,
  behaviour,
  followUpNumber,
}) => {
  const prompt = `You are an elite interviewer. The candidate gave a weak or incomplete answer.

Current question: ${currentQuestion}
Their answer: ${candidateAnswer}
Follow-up number: ${followUpNumber} (max 1 — be concise)

Write ONE short clarifying follow-up question on the SAME topic.
- Do NOT repeat the exact same wording as the current question.
- Do NOT ask about a different topic.
- Be encouraging, not judgmental.
- End with "?"
- ${SPOKEN_AUDIO_TAGS_INSTRUCTION}

Return ONLY JSON: {"content":"..."}`;

  try {
    const response = await interviewGeminiChat({
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `${WORLD_CLASS_INTERVIEWER_SYSTEM}\n${JSON_ONLY_SYSTEM_INSTRUCTION} One follow-up question. ${SPOKEN_AUDIO_TAGS_INSTRUCTION}`,
        },
        { role: "user", content: prompt },
      ],
      temperature: 0.5,
      max_tokens: 150,
    });
    const data = safeJsonParse(response.choices[0].message.content);
    let content = sanitizeSpokenContent(data.content || "");
    if (!content.includes("?")) {
      content =
        "Could you share a bit more detail or a specific example related to that?";
    }
    return content;
  } catch {
    return "Could you add a specific example to help me understand your approach better?";
  }
};

export const generateInterviewGreeting = async ({
  jobTitle,
  jobDescription,
  experienceLevel,
  candidateName,
  companyName,
  settings,
  interviewType = "job_specific",
  skills = [],
  candidateContext = {},
}) => {
  const maxQuestions = settings?.maxQuestions || 5;
  const behaviour = settings?.behaviour || "professional and encouraging";
  const typeLabel = interviewTypeLabel(interviewType);

  let firstQuestion;
  try {
    firstQuestion = await generateUniqueMainQuestion({
      interviewType,
      questionNumber: 1,
      maxQuestions,
      jobTitle,
      jobDescription,
      experienceLevel,
      skills,
      candidateName,
      companyName,
      candidateContext: {
        ...candidateContext,
        skills: skills.length ? skills : candidateContext.skills,
      },
      previousQuestions: [],
      dedupePool: [],
    });
  } catch (err) {
    console.warn(
      "[generateInterviewGreeting] question gen failed:",
      err.message,
    );
    firstQuestion = getFallbackInterviewQuestion(1);
  }

  const draft = `Hello ${candidateName?.split(" ")[0] || "there"}, I'm your AI interviewer from ${companyName || "Plavist"}. This is a ${typeLabel} with about ${maxQuestions} questions. Let's begin. ${firstQuestion}`;

  let content = sanitizeSpokenContent(draft);

  return {
    content: content.includes("?") ? content : `${content} ${firstQuestion}`,
    questionNumber: 1,
    totalPlanned: maxQuestions,
    difficulty: getInterviewDifficultyProfile(interviewType, experienceLevel)
      .rigor,
  };
};

export const generateConversationAnalysis = async ({
  candidateName,
  jobTitle,
  experienceLevel,
  messages,
  settings,
}) => {
  const customPrompt = settings?.customPrompt || "";

  const transcript = messages
    .map((m) => {
      const label = m.role === "ai" ? "Interviewer" : "Candidate";
      let line = `${label}: ${m.content}`;
      if (m.evaluation) {
        line += `\n  [Evaluation: relevance=${m.evaluation.relevance}, depth=${m.evaluation.depth}, clarity=${m.evaluation.clarity}, overall=${m.evaluation.overall}]`;
      }
      return line;
    })
    .join("\n\n");

  const prompt = `You are an expert HR analyst conducting a final evaluation of an AI interview.
${customPrompt ? `Additional instructions from the hiring team: ${customPrompt}` : ""}

Candidate: ${candidateName}
Job Title: ${jobTitle || "General Interview"}
Experience Level Required: ${experienceLevel || "Not specified"}

FULL INTERVIEW TRANSCRIPT:
${transcript}

Analyze the complete interview and provide a structured evaluation.

SCORING (0-100):
- overallScore, communicationScore, technicalScore, matchScore

RECOMMENDATION:
- "strong_yes": score > 85
- "yes": score 70-85
- "neutral": score 50-69
- "no": score 30-49
- "strong_no": score < 30

Return ONLY valid JSON:
{
  "overallScore": number,
  "communicationScore": number,
  "technicalScore": number,
  "matchScore": number,
  "summary": "string (2-3 paragraph evaluation)",
  "strengths": ["string"],
  "weaknesses": ["string"],
  "greenFlags": ["string"],
  "redFlags": ["string"],
  "recommendation": "strong_yes" | "yes" | "neutral" | "no" | "strong_no"
}`;

  const response = await interviewGeminiChat({
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          "You are a JSON-only API. Return ONLY valid JSON. No markdown, no code fences.",
      },
      { role: "user", content: prompt },
    ],
    temperature: 0.3,
    max_tokens: 4096,
    model: VERTEX_ANALYSIS_MODEL,
  });

  return safeJsonParse(response.choices[0].message.content);
};

/**
 * NEW MAIN FUNCTION - Single LLM call version
 * This replaces generateNextInterviewMessage + all the old helper functions
 */
export const generateInterviewerResponse = async ({
  jobTitle,
  jobDescription,
  experienceLevel,
  skills,
  candidateName,
  companyName,
  messages,
  questionsAsked,
  settings,
  interviewType = "job_specific",
  candidateContext = {},
}) => {
  const maxQuestions = settings?.maxQuestions || 5;
  const behaviour = settings?.behaviour || "professional and encouraging";
  const followUpEnabled = settings?.followUpEnabled !== false;
  const maxFollowUps = settings?.maxFollowUps ?? 1;

  // Step 1: Parse conversation state locally (fast, no LLM)
  const state = parseInterviewState(messages);
  const mainQuestionsAsked = state.mainQuestionCount || questionsAsked || 1;

  // Step 2: Build compact context (we keep this helper)
  const contextBlock = buildInterviewContextBlock({
    interviewType,
    jobTitle,
    jobDescription,
    experienceLevel,
    skills,
    candidateContext,
    companyName,
  });

  // Step 3: Create ONE powerful system prompt + user prompt
  const systemPrompt = `${WORLD_CLASS_INTERVIEWER_SYSTEM}

You are a world-class, warm, and professional AI interviewer. 
Speak naturally like Claude or Grok - friendly but focused, encouraging but honest.
Never mention scores, never say the candidate is struggling.
Keep responses concise (max 2-3 sentences).

Rules for this interview:
- Interview type: ${interviewTypeLabel(interviewType)}
- Total main questions: ${maxQuestions}
- Current main question count: ${mainQuestionsAsked}
- Tone: ${behaviour}
- Follow-ups are allowed only if answer is incomplete/weak (max ${maxFollowUps} per question)

Output MUST be valid JSON with this exact structure:
{
  "action": "next_question" | "followup" | "prompt_end",
  "content": "spoken text to say to candidate (natural, ends with ? if question)",
  "questionNumber": number,
  "decisionReason": "short internal reason"
}`;

  const userPrompt = `${contextBlock}

Current conversation state:
- Last main question: ${state.lastMainQuestionText || "None"}
- Candidate's last answer: ${state.lastCandidateText || "None"}
- Wants to skip: ${state.wantsSkip ? "Yes" : "No"}
- Follow-ups on current question: ${state.followUpsOnCurrent}

Decide and respond naturally.`;

  // Step 4: Make SINGLE LLM call
  try {
    const response = await interviewGeminiChat({
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.6, // Good balance for natural + consistent
      max_tokens: 450,
      stream: false,
    });

    const data = safeJsonParse(response.choices[0].message.content);

    let content = data.content ? sanitizeSpokenContent(data.content) : "";

    // Safety fallbacks
    if (!content) {
      content = state.wantsSkip
        ? `No problem. Let's move to the next question.`
        : `Thank you for sharing. `;
    }

    const action = data.action || "next_question";
    const questionNumber = data.questionNumber || mainQuestionsAsked + 1;

    // Final cleanup
    if (action === "prompt_end") {
      content = getPromptEndMessage(candidateName);
    } else if (!content.includes("?") && action !== "prompt_end") {
      content += " Could you tell me more?";
    }

    return {
      content: content.trim(),
      action,
      questionNumber,
      decisionReason: data.decisionReason || "Natural progression",
    };
  } catch (err) {
    console.error("[generateInterviewerResponse] LLM failed:", err.message);

    // Strong fallback
    const fallbackContent = `Thank you. Let's continue. Can you tell me about a time you faced a challenging situation in a project?`;

    return {
      content: fallbackContent,
      action:
        mainQuestionsAsked >= maxQuestions - 1 ? "prompt_end" : "next_question",
      questionNumber: mainQuestionsAsked + 1,
      decisionReason: "Fallback due to error",
    };
  }
};
