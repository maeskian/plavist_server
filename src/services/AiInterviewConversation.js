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
  const difficulty = getInterviewDifficultyProfile(interviewType, experienceLevel);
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
 * Generate a unique main interview question dynamically (no question bank).
 */
const generateDynamicMainQuestion = async ({
  interviewType,
  questionNumber,
  maxQuestions,
  jobTitle,
  jobDescription,
  experienceLevel,
  skills,
  candidateName,
  companyName,
  candidateContext,
  previousQuestions = [],
  regenerationAttempt = 0,
}) => {
  const difficulty = getInterviewDifficultyProfile(interviewType, experienceLevel);
  const focusHint = getQuestionFocusHint(
    interviewType,
    questionNumber,
    maxQuestions,
  );
  const contextBlock = buildInterviewContextBlock({
    interviewType,
    jobTitle,
    jobDescription,
    experienceLevel,
    skills,
    candidateContext,
    companyName,
  });

  const priorList =
    previousQuestions.length > 0
      ? previousQuestions
          .map((q, i) => `${i + 1}. ${q}`)
          .join("\n")
      : "None yet — this is the first question.";

  const antiRepeatExtra =
    regenerationAttempt > 0
      ? `\nCRITICAL: Your last attempt was too similar to a prior question. Pick a COMPLETELY DIFFERENT topic and wording. Attempt ${regenerationAttempt + 1}.`
      : "";

  const prompt = `${contextBlock}

You are generating main question ${questionNumber} of ${maxQuestions} for candidate ${candidateName || "the candidate"}.

THEMATIC FOCUS FOR THIS SLOT: ${focusHint}

QUESTIONS ALREADY ASKED IN THIS INTERVIEW (do NOT repeat or rephrase these):
${priorList}

RULES:
- Generate exactly ONE new interview question.
- Must be semantically distinct from all prior questions.
- ${difficulty.depth}
- Do NOT lower difficulty based on hypothetical weak answers — maintain ${difficulty.rigor} rigor.
- Avoid generic HR clichés.
- Reference candidate skills or experience when relevant.
- Spoken-friendly, max 2 sentences, must end with "?"
${antiRepeatExtra}

Return ONLY JSON: {"question":"..."}`;

  try {
    const response = await interviewGeminiChat({
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `${WORLD_CLASS_INTERVIEWER_SYSTEM}\n${JSON_ONLY_SYSTEM_INSTRUCTION}`,
        },
        { role: "user", content: prompt },
      ],
      temperature: 0.65 + regenerationAttempt * 0.1,
      max_tokens: 220,
    });

    const data = safeJsonParse(response.choices[0].message.content);
    let question = sanitizeSpokenContent(data.question || "");
    if (!question.includes("?")) {
      question = `${question}?`.replace(/\?\?+$/, "?");
    }
    if (question) return question;
  } catch (err) {
    console.warn(
      "[generateDynamicMainQuestion] JSON/LLM failed, using fallback:",
      err.message,
    );
  }

  return getFallbackInterviewQuestion(questionNumber);
};

/**
 * Generate a unique question with in-session deduplication retries.
 */
const generateUniqueMainQuestion = async (params) => {
  const dedupePool = params.dedupePool || params.previousQuestions || [];

  for (let attempt = 0; attempt < MAX_QUESTION_REGENERATION_ATTEMPTS; attempt++) {
    const question = await generateDynamicMainQuestion({
      ...params,
      regenerationAttempt: attempt,
    });

    if (
      question &&
      !isDuplicateQuestion(question, dedupePool, DUPLICATE_QUESTION_THRESHOLD)
    ) {
      return question;
    }
  }

  // Last resort: force uniqueness with explicit constraint
  const fallback = await generateDynamicMainQuestion({
    ...params,
    regenerationAttempt: MAX_QUESTION_REGENERATION_ATTEMPTS,
    previousQuestions: [
      ...params.previousQuestions,
      "UNIQUE TOPIC REQUIRED — avoid all prior themes entirely.",
    ],
  });
  return fallback || "Could you walk me through a specific project where your decisions made a measurable difference?";
};

/**
 * Build transition: brief feedback on last answer + next dynamic question.
 */
const buildNextQuestionTransition = async ({
  interviewType,
  questionNumber,
  maxQuestions,
  jobTitle,
  jobDescription,
  experienceLevel,
  skills,
  candidateName,
  companyName,
  candidateContext,
  previousQuestions,
  dedupePool,
  lastQuestion,
  lastAnswer,
  lastEvaluation,
  wantsSkip,
  behaviour,
}) => {
  const nextQuestion = await generateUniqueMainQuestion({
    interviewType,
    questionNumber,
    maxQuestions,
    jobTitle,
    jobDescription,
    experienceLevel,
    skills,
    candidateName,
    companyName,
    candidateContext,
    previousQuestions,
    dedupePool,
  });

  if (wantsSkip) {
    const skipLine = getSkipAcknowledgment("next_question", nextQuestion);
    return skipLine || `No problem. ${nextQuestion}`;
  }

  const evalHint = lastEvaluation
    ? `Last answer scores (internal, do not mention numbers): relevance=${lastEvaluation.relevance}, depth=${lastEvaluation.depth}, clarity=${lastEvaluation.clarity}, overall=${lastEvaluation.overall}.`
    : "";

  const prompt = `You are a world-class interviewer. Write ONE spoken response with:
1) A brief, warm acknowledgment of the candidate's last answer (1 short sentence — encouraging but honest tone; never mention scores)
2) The EXACT next question provided below (do not change its topic or meaning)

Interview type: ${interviewTypeLabel(interviewType)}
Candidate: ${candidateName}
Tone: ${behaviour}
Last question: ${lastQuestion}
Their answer: ${lastAnswer}
${evalHint}

NEXT QUESTION (use verbatim, only light natural phrasing allowed):
${nextQuestion}

Rules:
- Keep the same next question topic — do not invent a different question.
- Max 3 sentences total.
- Must end with "?"
- Never say the candidate is struggling.
- ${SPOKEN_AUDIO_TAGS_INSTRUCTION}

Return ONLY JSON: {"content":"..."}`;

  try {
    const response = await interviewGeminiChat({
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `${WORLD_CLASS_INTERVIEWER_SYSTEM}\n${JSON_ONLY_SYSTEM_INSTRUCTION} ${SPOKEN_AUDIO_TAGS_INSTRUCTION}`,
        },
        { role: "user", content: prompt },
      ],
      temperature: 0.45,
      max_tokens: 280,
    });
    const data = safeJsonParse(response.choices[0].message.content);
    let content = sanitizeSpokenContent(data.content || "");
    if (!content.includes("?")) {
      content = `Thanks for sharing that. ${nextQuestion}`;
    }
    return content;
  } catch {
    const ack =
      lastEvaluation?.overall >= 7
        ? "That's a solid answer — thank you."
        : lastEvaluation?.overall >= 4
          ? "Thanks for sharing that."
          : "I appreciate your response.";
    return sanitizeSpokenContent(`${ack} ${nextQuestion}`);
  }
};

/**
 * Evaluate the candidate's last answer only (scores + brief note). No flow decisions here.
 */
const scoreCandidateAnswer = async ({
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
 * Polish a scripted line into natural speech (optional LLM pass).
 */
const polishSpokenLine = async ({
  draft,
  action,
  candidateName,
  behaviour,
}) => {
  if (!draft || action === "end" || action === "prompt_end") {
    return sanitizeSpokenContent(draft);
  }

  const prompt = `Rewrite this interviewer line to sound warm, human, and professional.
Candidate name: ${candidateName}
Tone: ${behaviour}
Rules:
- Keep the SAME meaning and the SAME question (do not change topics).
- One short acknowledgment if needed, then the question.
- Must end with "?" if this is a question.
- Never mention scores or say the candidate is struggling.
- Max 2 sentences.
- ${SPOKEN_AUDIO_TAGS_INSTRUCTION}

Draft:
${draft}

Return ONLY JSON: {"content":"..."}`;

  try {
    const response = await interviewGeminiChat({
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `${JSON_ONLY_SYSTEM_INSTRUCTION} ${SPOKEN_AUDIO_TAGS_INSTRUCTION}`,
        },
        { role: "user", content: prompt },
      ],
      temperature: 0.4,
      max_tokens: 200,
    });
    const data = safeJsonParse(response.choices[0].message.content);
    return sanitizeSpokenContent(data.content || draft);
  } catch {
    return sanitizeSpokenContent(draft);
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
    console.warn("[generateInterviewGreeting] question gen failed:", err.message);
    firstQuestion = getFallbackInterviewQuestion(1);
  }

  const draft = `Hello ${candidateName?.split(" ")[0] || "there"}, I'm your AI interviewer from ${companyName || "Plavist"}. This is a ${typeLabel} with about ${maxQuestions} questions. Let's begin. ${firstQuestion}`;

  let content = sanitizeSpokenContent(draft);
  if (INTERVIEW_POLISH_SPOKEN) {
    try {
      content = await polishSpokenLine({
        draft,
        action: "next_question",
        candidateName,
        behaviour,
      });
    } catch (err) {
      console.warn("[generateInterviewGreeting] polish failed:", err.message);
      content = sanitizeSpokenContent(draft);
    }
  }

  return {
    content: content.includes("?") ? content : `${content} ${firstQuestion}`,
    questionNumber: 1,
    totalPlanned: maxQuestions,
    difficulty: getInterviewDifficultyProfile(interviewType, experienceLevel)
      .rigor,
  };
};

export const generateNextInterviewMessage = async ({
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

  const state = parseInterviewState(messages);
  const mainQuestionsAsked = state.mainQuestionCount || questionsAsked || 1;
  const dedupePool = extractAskedQuestionsForDedup(messages);
  const mainQuestionTexts = extractMainQuestionTexts(messages);
  const mergedContext = {
    ...candidateContext,
    skills: Array.isArray(skills) && skills.length ? skills : candidateContext.skills,
  };

  const decision = resolveInterviewAction({
    state,
    mainQuestionsAsked,
    maxQuestions,
    followUpEnabled,
    maxFollowUps,
    messages,
  });

  let action = decision.action;
  let questionNumber = mainQuestionsAsked;

  const buildSpokenContent = async (evaluation) => {
    if (action === "followup") {
      const followUp = await buildFollowUpQuestion({
        currentQuestion: state.lastMainQuestionText,
        candidateAnswer: state.lastCandidateText,
        candidateName,
        behaviour,
        followUpNumber: state.followUpsOnCurrent + 1,
      });
      if (isDuplicateQuestion(followUp, dedupePool, DUPLICATE_QUESTION_THRESHOLD)) {
        return {
          content: "",
          actionOverride:
            mainQuestionsAsked >= maxQuestions - 1 ? "prompt_end" : "next_question",
        };
      }
      return { content: followUp };
    }

    if (action === "prompt_end") {
      return { content: getPromptEndMessage(candidateName) };
    }

    if (action === "next_question") {
      const nextIndex = mainQuestionsAsked + 1;

      let line = await buildNextQuestionTransition({
        interviewType,
        questionNumber: nextIndex,
        maxQuestions,
        jobTitle,
        jobDescription,
        experienceLevel,
        skills: mergedContext.skills || [],
        candidateName,
        companyName,
        candidateContext: mergedContext,
        previousQuestions: mainQuestionTexts,
        dedupePool,
        lastQuestion: state.lastMainQuestionText,
        lastAnswer: state.lastCandidateText,
        lastEvaluation: evaluation,
        wantsSkip: state.wantsSkip,
        behaviour,
      });

      if (INTERVIEW_POLISH_SPOKEN) {
        line = await polishSpokenLine({
          draft: line,
          action: "next_question",
          candidateName,
          behaviour,
        });
      }

      if (isDuplicateQuestion(line, dedupePool, DUPLICATE_QUESTION_THRESHOLD)) {
        const freshQuestion = await generateUniqueMainQuestion({
          interviewType,
          questionNumber: nextIndex,
          maxQuestions,
          jobTitle,
          jobDescription,
          experienceLevel,
          skills: mergedContext.skills || [],
          candidateName,
          companyName,
          candidateContext: mergedContext,
          previousQuestions: mainQuestionTexts,
          dedupePool,
        });
        line = state.wantsSkip
          ? getSkipAcknowledgment("next_question", freshQuestion) || freshQuestion
          : `Thanks for sharing that. ${freshQuestion}`;
      }

      return { content: line, questionNumber: nextIndex };
    }

    return { content: "" };
  };

  const evaluation = await scoreCandidateAnswer({
    lastQuestion: state.lastMainQuestionText,
    candidateAnswer: state.lastCandidateText,
    interviewType,
  });

  const spoken = await buildSpokenContent(evaluation);

  if (spoken.actionOverride) {
    action = spoken.actionOverride;
  }
  let content = spoken.content;
  if (spoken.questionNumber != null) {
    questionNumber = spoken.questionNumber;
  }

  if (action === "prompt_end" && !content) {
    content = getPromptEndMessage(candidateName);
    questionNumber = mainQuestionsAsked;
  } else if (action === "next_question" && !content) {
    const freshQuestion = await generateUniqueMainQuestion({
      interviewType,
      questionNumber: mainQuestionsAsked + 1,
      maxQuestions,
      jobTitle,
      jobDescription,
      experienceLevel,
      skills: mergedContext.skills || [],
      candidateName,
      companyName,
      candidateContext: mergedContext,
      previousQuestions: mainQuestionTexts,
      dedupePool,
    });
    content = sanitizeSpokenContent(`Thanks for sharing that. ${freshQuestion}`);
    questionNumber = mainQuestionsAsked + 1;
  }

  content = sanitizeSpokenContent(content);
  if (action === "prompt_end") {
    content = content.replace(/\?+\s*$/, "").trim();
    if (
      !content.toLowerCase().includes("end interview") &&
      !content.toLowerCase().includes("click")
    ) {
      content = getPromptEndMessage(candidateName);
    }
  } else if (action !== "prompt_end" && !content.includes("?")) {
    content += " Could you tell me more about that?";
  }

  return {
    content,
    action,
    evaluation,
    questionNumber,
    difficulty: getInterviewDifficultyProfile(interviewType, experienceLevel).rigor,
    decisionReason: decision.reason,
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

export { convertTextToSpeech };
