import {
  geminiChatCompletion,
  JSON_ONLY_SYSTEM_INSTRUCTION,
  VERTEX_ANALYSIS_MODEL,
  VERTEX_FAST_MODEL,
} from "./vertexGemini.service.js";
import { INTERVIEW_LLM_SCORING } from "../config/vertexModels.config.js";
import { safeJsonParse } from "../utils/safeJsonParse.utils.js";
import { parseInterviewState } from "../utils/interviewState.utils.js";
import { getPromptEndMessage } from "../config/interviewQuestionBank.js";
import {
  WORLD_CLASS_INTERVIEWER_SYSTEM,
  getInterviewDifficultyProfile,
  getQuestionFocusHint,
  formatCandidateContext,
} from "../config/interviewPrompts.config.js";
import InterviewSession from "../models/InterviewSession.js";
import crypto from "crypto";

// ─── Internal helper ──────────────────────────────────────────────────────────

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

// ─── Answer scoring ───────────────────────────────────────────────────────────

export const scoreCandidateAnswer = async ({
  lastQuestion,
  candidateAnswer,
  interviewType,
}) => {
  if (!INTERVIEW_LLM_SCORING) return;

  const prompt = `You are scoring a spoken interview answer. Return ONLY JSON.

Interview type: ${interviewTypeLabel(interviewType)}
Question asked: ${lastQuestion}
Candidate answer: ${candidateAnswer}

Score 0-10 for relevance, depth, clarity, overall.
If answer is only a greeting or nonsense, overall must be <= 3.

JSON only: {"relevance":number,"depth":number,"clarity":number,"overall":number}`;

  try {
    const response = await interviewGeminiChat({
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `${JSON_ONLY_SYSTEM_INSTRUCTION} Return four numeric fields.`,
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
    console.error("[scoreCandidateAnswer]", err.message);
  }
};

// ─── generateInterviewSession ─────────────────────────────────────────────────
// Generates N questions (mix of verbal + coding for skill_based/job_specific).
// For general interviews: all verbal.
// For skill_based/job_specific: last 1-2 questions can be coding.

export const generateInterviewSession = async ({
  interviewId,
  jobTitle,
  jobDescription,
  experienceLevel,
  skills = [],
  candidateContext = {},
  companyName,
  settings,
  interviewType = "job_specific",
}) => {
  const maxQuestions = settings?.maxQuestions || 5;

  // Decide how many coding questions to include
  // general = 0 coding, skill_based/job_specific = 1 coding question (last slot)
  const codingCount = interviewType === "general" ? 0 : 1;
  const verbalCount = maxQuestions - codingCount;

  const focusHints = Array.from({ length: verbalCount }, (_, i) =>
    getQuestionFocusHint(interviewType, i + 1, maxQuestions),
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

  const seed = crypto.randomBytes(6).toString("hex");

  // ── Generate verbal questions ──────────────────────────────────────────────
  const verbalSystemPrompt = `${WORLD_CLASS_INTERVIEWER_SYSTEM}
${JSON_ONLY_SYSTEM_INSTRUCTION}

Generate a question bank for a live interview. Each question must be:
- Completely unique — no two questions overlap in topic or phrasing
- Specific to the candidate profile and role context
- Non-generic — NEVER use "Tell me about yourself", "What are your strengths?", "Where do you see yourself in 5 years?"
- Spoken-friendly — natural, ends with "?"
- Tailored to the assigned focus topic

Return ONLY valid JSON.`;

  const verbalUserPrompt = `${contextBlock}

Seed: ${seed}

Generate exactly ${verbalCount} verbal interview questions.

Focus topics:
${focusHints.map((h, i) => `Question ${i + 1}: ${h}`).join("\n")}

Return JSON:
{
  "questions": [
    { "questionNumber": 1, "focus": "focus topic", "questionText": "spoken question ending with ?" }
  ]
}`;

  const verbalResponse = await interviewGeminiChat({
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: verbalSystemPrompt },
      { role: "user", content: verbalUserPrompt },
    ],
    temperature: 0.95,
    max_tokens: 1500,
  });

  const verbalData = safeJsonParse(verbalResponse.choices[0].message.content);
  const rawVerbal = verbalData.questions || [];

  if (!rawVerbal.length) {
    throw new Error(
      "[generateInterviewSession] Gemini returned no verbal questions",
    );
  }

  const verbalQuestions = rawVerbal.map((q, i) => ({
    questionId: `q-${i + 1}-${crypto.randomBytes(4).toString("hex")}`,
    type: "verbal",
    questionText: q.questionText || q.question || "",
    focus: q.focus || focusHints[i] || "",
    status: "pending",
    startedAt: null,
    completedAt: null,
    evaluation: null,
  }));

  // ── Generate coding question(s) if needed ──────────────────────────────────
  let codingQuestions = [];
  if (codingCount > 0) {
    const skillList = skills.length
      ? skills.slice(0, 6).join(", ")
      : "general programming";
    const codingSystemPrompt = `${JSON_ONLY_SYSTEM_INSTRUCTION}
You generate coding interview questions for a live technical interview.
Return ONLY valid JSON.`;

    const codingUserPrompt = `Role: ${jobTitle || "Software Engineer"}
Experience level: ${experienceLevel || "mid-level"}
Relevant skills: ${skillList}

Generate exactly ${codingCount} coding question(s). Each must be:
- A real, solvable coding problem appropriate for the experience level
- Include a clear problem statement
- Include 2-3 test cases with input and expected output
- Include starter code in the most relevant language (prefer JavaScript or Python)
- NOT a trivial hello-world problem

Return JSON:
{
  "questions": [
    {
      "questionNumber": 1,
      "focus": "coding challenge topic",
      "questionText": "Brief spoken intro: 'Now I have a coding challenge for you. [one sentence summary]'",
      "problemStatement": "Full problem description with constraints",
      "language": "javascript",
      "initialCode": "// starter code here",
      "testCases": [
        { "input": "example input", "expectedOutput": "expected output", "description": "what this tests" }
      ]
    }
  ]
}`;

    try {
      const codingResponse = await interviewGeminiChat({
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: codingSystemPrompt },
          { role: "user", content: codingUserPrompt },
        ],
        temperature: 0.8,
        max_tokens: 2000,
      });

      const codingData = safeJsonParse(
        codingResponse.choices[0].message.content,
      );
      const rawCoding = codingData.questions || [];

      codingQuestions = rawCoding.map((q, i) => ({
        questionId: `cq-${i + 1}-${crypto.randomBytes(4).toString("hex")}`,
        type: "code-solving",
        questionText:
          q.questionText || `Now I have a coding challenge for you.`,
        problemStatement: q.problemStatement || "",
        language: q.language || "javascript",
        initialCode: q.initialCode || "",
        testCases: q.testCases || [],
        focus: q.focus || "coding challenge",
        status: "pending",
        startedAt: null,
        completedAt: null,
        evaluation: null,
      }));
    } catch (err) {
      console.error(
        "[generateInterviewSession] Coding question generation failed:",
        err.message,
      );
      // Non-fatal — just skip coding questions
    }
  }

  const questions = [...verbalQuestions, ...codingQuestions];

  const session = await InterviewSession.findOneAndUpdate(
    { interviewId },
    { interviewId, questions, currentQuestionId: questions[0].questionId },
    { upsert: true, new: true },
  );

  console.log(
    `[InterviewSession] Created ${questions.length} questions (${verbalQuestions.length} verbal, ${codingQuestions.length} coding) for interview ${interviewId}`,
  );
  return session;
};

// ─── generateInterviewGreeting ────────────────────────────────────────────────
// Uses question 1 from the InterviewSession — no fallback, no static questions.
// If session doesn't exist yet it creates it first.

export const generateInterviewGreeting = async ({
  interviewId,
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
  const typeLabel = interviewTypeLabel(interviewType);

  // Load or create the session
  let session = await InterviewSession.findOne({ interviewId });
  if (!session) {
    session = await generateInterviewSession({
      interviewId,
      jobTitle,
      jobDescription,
      experienceLevel,
      skills,
      candidateContext,
      companyName,
      settings,
      interviewType,
    });
  }

  const firstQuestion = session.questions[0]?.questionText;
  if (!firstQuestion) {
    throw new Error("[generateInterviewGreeting] Session has no questions");
  }

  // Mark question 1 as active
  await InterviewSession.updateOne(
    { interviewId, "questions.questionId": session.questions[0].questionId },
    {
      $set: {
        "questions.$.status": "active",
        "questions.$.startedAt": new Date(),
        currentQuestionId: session.questions[0].questionId,
      },
    },
  );

  const firstName = candidateName?.split(" ")[0] || "there";
  const content = sanitizeSpokenContent(
    `Hello ${firstName}, I'm your AI interviewer from ${companyName || "Plavist"}. This is a ${typeLabel} with ${maxQuestions} questions. Let's begin. ${firstQuestion}`,
  );

  return {
    content,
    questionNumber: 1,
    totalPlanned: maxQuestions,
    currentQuestionId: session.questions[0].questionId,
    difficulty: getInterviewDifficultyProfile(interviewType, experienceLevel)
      .rigor,
  };
};

// ─── generateInterviewerResponse ─────────────────────────────────────────────

export const generateInterviewerResponse = async ({
  interviewId,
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
  const followUpEnabled = settings?.followUpEnabled !== false;
  const maxFollowUps = settings?.maxFollowUps ?? 1;
  const behaviour = settings?.behaviour || "professional and encouraging";

  const state = parseInterviewState(messages);
  const mainQuestionsAsked = state.mainQuestionCount || questionsAsked || 1;

  const session = await InterviewSession.findOne({ interviewId });

  // ── 1. Candidate asked to repeat the current question ─────────────────────
  if (state.wantsRepeat) {
    const currentQ = getCurrentSessionQuestion(session, mainQuestionsAsked - 1);
    const repeatText = currentQ?.questionText || state.lastMainQuestionText;
    if (repeatText) {
      return {
        content: `Of course. ${repeatText}`,
        action: "repeat",
        questionNumber: mainQuestionsAsked,
        decisionReason: "candidate_requested_repeat",
      };
    }
  }

  // ── 2. Interview is done ───────────────────────────────────────────────────
  if (mainQuestionsAsked >= maxQuestions) {
    return {
      content: getPromptEndMessage(candidateName),
      action: "prompt_end",
      questionNumber: mainQuestionsAsked,
      decisionReason: "max_questions_reached",
    };
  }

  // ── 3. Candidate wants to skip ────────────────────────────────────────────
  if (state.wantsSkip) {
    const nextQ = getNextSessionQuestion(session, mainQuestionsAsked);
    if (!nextQ) {
      return {
        content: getPromptEndMessage(candidateName),
        action: "prompt_end",
        questionNumber: mainQuestionsAsked,
        decisionReason: "no_more_questions",
      };
    }
    await markQuestionActive(interviewId, nextQ.questionId);
    return buildNextQuestionResponse(
      nextQ,
      mainQuestionsAsked,
      "candidate_skip",
      "No problem.",
    );
  }

  // ── 4. Follow-up on weak / low-effort answer ──────────────────────────────
  // isLowEffort = answer is too short, greeting-only, or nonsense
  // Also trigger if the answer is clearly off-topic (handled by isLowEffort heuristic)
  const needsFollowUp =
    followUpEnabled &&
    state.followUpsOnCurrent < maxFollowUps &&
    state.isLowEffort;

  if (needsFollowUp) {
    const followUpContent = await generateFollowUp({
      currentQuestion: state.lastMainQuestionText,
      candidateAnswer: state.lastCandidateText,
      behaviour,
    });
    return {
      content: followUpContent,
      action: "followup",
      questionNumber: mainQuestionsAsked,
      decisionReason: "weak_answer_followup",
    };
  }

  // ── 5. Move to next question ───────────────────────────────────────────────
  const nextQ = getNextSessionQuestion(session, mainQuestionsAsked);
  if (!nextQ) {
    return {
      content: getPromptEndMessage(candidateName),
      action: "prompt_end",
      questionNumber: mainQuestionsAsked,
      decisionReason: "no_more_questions",
    };
  }

  await markQuestionActive(interviewId, nextQ.questionId);
  return buildNextQuestionResponse(
    nextQ,
    mainQuestionsAsked,
    "answer_accepted_next_question",
  );
};

// ─── Internal helpers ─────────────────────────────────────────────────────────

// currentQuestionNumber is 1-based count of main questions asked
// next question is at index = currentQuestionNumber (0-based)
function getNextSessionQuestion(session, currentQuestionNumber) {
  if (!session?.questions?.length) return null;
  return session.questions[currentQuestionNumber] || null;
}

// Get the current active question (0-based index)
function getCurrentSessionQuestion(session, zeroBasedIndex) {
  if (!session?.questions?.length) return null;
  return session.questions[Math.max(0, zeroBasedIndex)] || null;
}

const ACKNOWLEDGMENTS = [
  "Thank you.",
  "Got it.",
  "Appreciate that.",
  "Good.",
  "Thanks for sharing.",
];

function buildNextQuestionResponse(nextQ, currentCount, reason, prefix = null) {
  const ack =
    prefix ??
    ACKNOWLEDGMENTS[Math.floor(Math.random() * ACKNOWLEDGMENTS.length)];

  // Coding question — announce it clearly so the candidate knows what's coming
  if (nextQ.type === "code-solving") {
    return {
      content: `${ack} Now we have a coding challenge. ${nextQ.questionText}`,
      action: "next_question",
      questionNumber: currentCount + 1,
      decisionReason: reason,
      questionType: "code-solving",
      codingQuestion: {
        problemStatement: nextQ.problemStatement,
        language: nextQ.language,
        initialCode: nextQ.initialCode,
        testCases: nextQ.testCases,
      },
    };
  }

  return {
    content: `${ack} ${nextQ.questionText}`,
    action: "next_question",
    questionNumber: currentCount + 1,
    decisionReason: reason,
    questionType: "verbal",
  };
}

async function markQuestionActive(interviewId, questionId) {
  await InterviewSession.updateOne(
    { interviewId, "questions.questionId": questionId },
    {
      $set: {
        "questions.$.status": "active",
        "questions.$.startedAt": new Date(),
        currentQuestionId: questionId,
      },
    },
  );
}

async function generateFollowUp({
  currentQuestion,
  candidateAnswer,
  behaviour,
}) {
  const prompt = `You are an interviewer. The candidate gave a weak or incomplete answer.

Current question: ${currentQuestion}
Their answer: ${candidateAnswer}

Write ONE short clarifying follow-up question on the SAME topic.
- Do NOT repeat the exact same wording
- Do NOT ask about a different topic
- Be encouraging, tone: ${behaviour}
- End with "?"

Return ONLY JSON: {"content":"..."}`;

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
      temperature: 0.7,
      max_tokens: 150,
    });
    const data = safeJsonParse(response.choices[0].message.content);
    const content = sanitizeSpokenContent(data.content || "");
    return content.includes("?")
      ? content
      : "Could you share a specific example to help me understand better?";
  } catch {
    return "Could you add a bit more detail or a specific example?";
  }
}

// ─── generateConversationAnalysis ────────────────────────────────────────────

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

SCORING (0-100): overallScore, communicationScore, technicalScore, matchScore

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
