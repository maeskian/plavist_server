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
  detectSkipRequest,
} from "../utils/interviewState.utils.js";
import {
  pickQuestionFromBank,
  getClosingMessage,
  getPromptEndMessage,
  getSkipAcknowledgment,
} from "../config/interviewQuestionBank.js";

/** Injected into spoken-line prompts so Gemini TTS can use markup tags */
const SPOKEN_AUDIO_TAGS_INSTRUCTION = `The "content" string is read aloud by text-to-speech. Include 1–3 natural inline audio tags where helpful, e.g. [short pause], [enthusiasm], [curiosity], [interest], [slow]. Keep tags inside the spoken text only; JSON must stay valid.`;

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
  const prompt = `You are a friendly interviewer. The candidate gave a weak or incomplete answer.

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
          content: `${JSON_ONLY_SYSTEM_INSTRUCTION} One follow-up question. ${SPOKEN_AUDIO_TAGS_INSTRUCTION}`,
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
  candidateName,
  companyName,
  settings,
  interviewType = "job_specific",
  skills = [],
}) => {
  const maxQuestions = settings?.maxQuestions || 5;
  const behaviour = settings?.behaviour || "professional and encouraging";
  const typeLabel = interviewTypeLabel(interviewType);

  const firstQuestion = pickQuestionFromBank({
    interviewType,
    questionIndex: 0,
    askedQuestionTexts: [],
    candidateName,
    skills,
  });

  const draft = `Hello ${candidateName?.split(" ")[0] || "there"}, I'm your AI interviewer from ${companyName || "Plavist"}. This is a ${typeLabel} with about ${maxQuestions} questions. Let's begin. ${firstQuestion}`;

  let content = sanitizeSpokenContent(draft);
  if (INTERVIEW_POLISH_SPOKEN) {
    content = await polishSpokenLine({
      draft,
      action: "next_question",
      candidateName,
      behaviour,
    });
  }

  return {
    content: content.includes("?") ? content : `${content} ${firstQuestion}`,
    questionNumber: 1,
    totalPlanned: maxQuestions,
    difficulty: "medium",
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
}) => {
  const maxQuestions = settings?.maxQuestions || 5;
  const behaviour = settings?.behaviour || "professional and encouraging";
  const followUpEnabled = settings?.followUpEnabled !== false;
  const maxFollowUps = settings?.maxFollowUps ?? 1;

  const state = parseInterviewState(messages);
  const mainQuestionsAsked = state.mainQuestionCount || questionsAsked || 1;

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

  const buildSpokenContent = async () => {
    if (action === "followup") {
      const followUp = await buildFollowUpQuestion({
        currentQuestion: state.lastMainQuestionText,
        candidateAnswer: state.lastCandidateText,
        candidateName,
        behaviour,
        followUpNumber: state.followUpsOnCurrent + 1,
      });
      if (isDuplicateQuestion(followUp, state.allAiSpoken)) {
        return { content: "", actionOverride: mainQuestionsAsked >= maxQuestions - 1 ? "prompt_end" : "next_question" };
      }
      return { content: followUp };
    }

    if (action === "prompt_end") {
      return { content: getPromptEndMessage(candidateName) };
    }

    if (action === "next_question") {
      const nextIndex = mainQuestionsAsked;
      const bankQuestion = pickQuestionFromBank({
        interviewType,
        questionIndex: nextIndex,
        askedQuestionTexts: state.askedQuestionTexts,
        candidateName,
        skills: Array.isArray(skills) ? skills : [],
      });

      let draft;
      if (state.wantsSkip) {
        draft = getSkipAcknowledgment("next_question", bankQuestion) || bankQuestion;
      } else {
        const ackPhrases = [
          "Thanks for sharing that.",
          "I appreciate your answer.",
          "Got it, thank you.",
        ];
        draft = `${ackPhrases[nextIndex % ackPhrases.length]} ${bankQuestion}`;
      }

      let line = INTERVIEW_POLISH_SPOKEN
        ? await polishSpokenLine({
            draft,
            action: "next_question",
            candidateName,
            behaviour,
          })
        : sanitizeSpokenContent(draft);

      if (isDuplicateQuestion(line, state.allAiSpoken)) {
        const fallback = pickQuestionFromBank({
          interviewType,
          questionIndex: nextIndex + 1,
          askedQuestionTexts: [...state.askedQuestionTexts, line],
          candidateName,
          skills,
        });
        line = state.wantsSkip
          ? getSkipAcknowledgment("next_question", fallback) || fallback
          : `Thanks. ${fallback}`;
      }

      return { content: line, questionNumber: mainQuestionsAsked + 1 };
    }

    return { content: "" };
  };

  const [evaluation, spoken] = await Promise.all([
    scoreCandidateAnswer({
      lastQuestion: state.lastMainQuestionText,
      candidateAnswer: state.lastCandidateText,
      interviewType,
    }),
    buildSpokenContent(),
  ]);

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
    const bankQuestion = pickQuestionFromBank({
      interviewType,
      questionIndex: mainQuestionsAsked,
      askedQuestionTexts: state.askedQuestionTexts,
      candidateName,
      skills: Array.isArray(skills) ? skills : [],
    });
    content = sanitizeSpokenContent(`Thanks. ${bankQuestion}`);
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
    difficulty: "medium",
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
