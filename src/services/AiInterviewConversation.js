import Groq from "groq-sdk";
import {
  parseInterviewState,
  resolveInterviewAction,
  isDuplicateQuestion,
  detectSkipRequest,
} from "../utils/interviewState.utils.js";
import {
  pickQuestionFromBank,
  getClosingMessage,
  getSkipAcknowledgment,
} from "../config/interviewQuestionBank.js";

const getGroq = () => new Groq({ apiKey: process.env.GROQ_API_KEY });

const INTERVIEW_MODEL =
  process.env.GROQ_INTERVIEW_MODEL || "llama-3.3-70b-versatile";
const FALLBACK_MODEL = "llama-3.1-8b-instant";

async function groqChat(params, model = INTERVIEW_MODEL) {
  try {
    return await getGroq().chat.completions.create({ ...params, model });
  } catch (err) {
    if (model === FALLBACK_MODEL) throw err;
    console.warn(
      `[Interview AI] ${model} failed (${err.message}), falling back to ${FALLBACK_MODEL}`,
    );
    return getGroq().chat.completions.create({ ...params, model: FALLBACK_MODEL });
  }
}

function safeJsonParse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    let inString = false;
    let escaped = false;
    let out = "";
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      if (escaped) {
        out += c;
        escaped = false;
      } else if (c === "\\") {
        out += c;
        escaped = true;
      } else if (c === '"') {
        inString = !inString;
        out += c;
      } else if (inString && c.charCodeAt(0) < 0x20) {
        switch (c) {
          case "\n":
            out += "\\n";
            break;
          case "\r":
            out += "\\r";
            break;
          case "\t":
            out += "\\t";
            break;
          default:
            out += `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`;
        }
      } else {
        out += c;
      }
    }
    return JSON.parse(out);
  }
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
const evaluateCandidateAnswer = async ({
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
    const response = await groqChat({
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: "Return only valid JSON with four numeric fields.",
        },
        { role: "user", content: prompt },
      ],
      temperature: 0.2,
      max_tokens: 120,
    });

    const raw = response.choices[0].message.content
      .replace(/```json\n?/g, "")
      .replace(/```\n?/g, "")
      .trim();
    const data = safeJsonParse(raw);
    return {
      relevance: Math.min(10, Math.max(0, Number(data.relevance) || 5)),
      depth: Math.min(10, Math.max(0, Number(data.depth) || 5)),
      clarity: Math.min(10, Math.max(0, Number(data.clarity) || 5)),
      overall: Math.min(10, Math.max(0, Number(data.overall) || 5)),
    };
  } catch (err) {
    console.error("[evaluateCandidateAnswer]", err.message);
    const low = detectSkipRequest(candidateAnswer) ? 3 : 5;
    return {
      relevance: low,
      depth: low,
      clarity: low,
      overall: low,
    };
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
  if (!draft || action === "end") {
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

Draft:
${draft}

Return ONLY JSON: {"content":"..."}`;

  try {
    const response = await groqChat({
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "JSON only." },
        { role: "user", content: prompt },
      ],
      temperature: 0.4,
      max_tokens: 200,
    });
    const raw = response.choices[0].message.content.trim();
    const data = safeJsonParse(raw);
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

Return ONLY JSON: {"content":"..."}`;

  try {
    const response = await groqChat({
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "JSON only. One follow-up question." },
        { role: "user", content: prompt },
      ],
      temperature: 0.5,
      max_tokens: 150,
    });
    const data = safeJsonParse(response.choices[0].message.content.trim());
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

  const content = await polishSpokenLine({
    draft,
    action: "next_question",
    candidateName,
    behaviour,
  });

  return {
    content: content.includes("?")
      ? content
      : `${content} ${firstQuestion}`,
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
  let evaluation = await evaluateCandidateAnswer({
    lastQuestion: state.lastMainQuestionText,
    candidateAnswer: state.lastCandidateText,
    interviewType,
  });

  if (state.wantsSkip) {
    evaluation = {
      relevance: 3,
      depth: 2,
      clarity: 4,
      overall: 3,
    };
  }

  let content = "";
  let questionNumber = mainQuestionsAsked;

  if (action === "followup") {
    content = await buildFollowUpQuestion({
      currentQuestion: state.lastMainQuestionText,
      candidateAnswer: state.lastCandidateText,
      candidateName,
      behaviour,
      followUpNumber: state.followUpsOnCurrent + 1,
    });

    if (isDuplicateQuestion(content, state.allAiSpoken)) {
      action = mainQuestionsAsked >= maxQuestions - 1 ? "end" : "next_question";
      content = "";
    } else {
      questionNumber = mainQuestionsAsked;
    }
  }

  if (action === "end") {
    content = getClosingMessage(candidateName);
    questionNumber = mainQuestionsAsked;
  } else if (action === "next_question") {
    const nextIndex = mainQuestionsAsked;
    const bankQuestion = pickQuestionFromBank({
      interviewType,
      questionIndex: nextIndex,
      askedQuestionTexts: state.askedQuestionTexts,
      candidateName,
      skills: Array.isArray(skills) ? skills : [],
    });

    if (state.wantsSkip) {
      const ack = getSkipAcknowledgment("next_question", bankQuestion);
      content = ack || bankQuestion;
    } else {
      const ackPhrases = [
        "Thanks for sharing that.",
        "I appreciate your answer.",
        "Got it, thank you.",
      ];
      const ack = ackPhrases[nextIndex % ackPhrases.length];
      content = `${ack} ${bankQuestion}`;
    }

    content = await polishSpokenLine({
      draft: content,
      action: "next_question",
      candidateName,
      behaviour,
    });

    if (isDuplicateQuestion(content, state.allAiSpoken)) {
      const fallback = pickQuestionFromBank({
        interviewType,
        questionIndex: nextIndex + 1,
        askedQuestionTexts: [...state.askedQuestionTexts, content],
        candidateName,
        skills,
      });
      content = state.wantsSkip
        ? getSkipAcknowledgment("next_question", fallback) || fallback
        : `Thanks. ${fallback}`;
    }

    questionNumber = mainQuestionsAsked + 1;
  }

  content = sanitizeSpokenContent(content);
  if (action === "end") {
    content = content.replace(/\?+\s*$/, "").trim();
    if (!content.toLowerCase().includes("complete")) {
      content = getClosingMessage(candidateName);
    }
  } else if (!content.includes("?")) {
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

  const response = await groqChat({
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
  });

  const raw = response.choices[0].message.content
    .replace(/```json\n?/g, "")
    .replace(/```\n?/g, "")
    .trim();
  return safeJsonParse(raw);
};
