// services/AiInterviewConversation.js
import {
  geminiChatCompletion,
  JSON_ONLY_SYSTEM_INSTRUCTION,
  VERTEX_ANALYSIS_MODEL,
  VERTEX_FAST_MODEL,
} from "./vertexGemini.service.js";
import { INTERVIEW_LLM_SCORING } from "../config/vertexModels.config.js";
import { safeJsonParse } from "../utils/safeJsonParse.utils.js";
import { parseInterviewState } from "../utils/interviewState.utils.js";
import {
  getFallbackInterviewQuestion,
  getPromptEndMessage,
} from "../config/interviewQuestionBank.js";
import {
  WORLD_CLASS_INTERVIEWER_SYSTEM,
  getInterviewDifficultyProfile,
  getQuestionFocusHint,
  formatCandidateContext,
} from "../config/interviewPrompts.config.js";
import InterviewSession from "../models/InterviewSession.js";
import crypto from "crypto";

/* ==================== INTERNAL HELPERS ==================== */

async function interviewGeminiChat(params) {
  return geminiChatCompletion({
    ...params,
    model: params.model || VERTEX_FAST_MODEL,
  });
}

function sanitizeSpokenContent(text) {
  let content = String(text || "").trim();

  const badPatterns = [
    /\b(relevance|depth|clarity|overall)\s*(score)?\s*[:=]?\s*\d+/gi,
    /\bscored?\s+\d+/gi,
    /\byour\s+(last\s+)?answer\s+(scored|got|received)\b/gi,
    /\b(unfortunately|struggling|trouble|weak)\b/gi,
  ];

  for (const pattern of badPatterns) {
    content = content.replace(pattern, "").trim();
  }
  return content.replace(/\s{2,}/g, " ");
}

function buildVerbalQuestion(questionText, index) {
  return {
    questionId: `q-${index + 1}-${crypto.randomBytes(4).toString("hex")}`,
    type: "verbal",
    questionText,
    focus: "",
    status: "pending",
    startedAt: null,
    completedAt: null,
    evaluation: null,
  };
}

function ensureVerbalQuestionCount(questions, count) {
  const withText = questions.filter((q) => q.questionText?.trim());
  const result = [...withText];
  while (result.length < count) {
    result.push(
      buildVerbalQuestion(getFallbackInterviewQuestion(result.length + 1), result.length),
    );
  }
  return result;
}

const interviewTypeLabel = (interviewType) => {
  if (interviewType === "general") return "general behavioral interview";
  if (interviewType === "skill_based")
    return "skills and experience assessment";
  return "job-specific technical interview";
};

/* ==================== CONTEXT BUILDING ==================== */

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
      ? `Job Title: ${jobTitle || "Not specified"}
Job Description: ${jobDescription || "Not specified"}
Required Experience: ${experienceLevel || "Not specified"}
Required Skills: ${Array.isArray(skills) && skills.length ? skills.join(", ") : "Not specified"}`
      : "";

  return `Interview Type: ${interviewTypeLabel(interviewType)}
Company: ${companyName || "Plavist"}
Difficulty: ${difficulty.label} (${difficulty.rigor})
${difficulty.description}

Candidate Profile:
${profileBlock}

${jobBlock ? `\nRole Context:\n${jobBlock}` : ""}`;
};

/* ==================== ANSWER SCORING ==================== */

export const scoreCandidateAnswer = async ({
  lastQuestion,
  candidateAnswer,
  interviewType,
}) => {
  if (!INTERVIEW_LLM_SCORING) return null;

  const prompt = `Score the following spoken interview answer. Return ONLY JSON.

Question: ${lastQuestion}
Answer: ${candidateAnswer}

Interview Type: ${interviewTypeLabel(interviewType)}

Score each category from 0-10:
- relevance, depth, clarity, overall

If answer is very short, off-topic, or nonsense → overall <= 3.

Return JSON only:
{"relevance": number, "depth": number, "clarity": number, "overall": number}`;

  try {
    const response = await interviewGeminiChat({
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: JSON_ONLY_SYSTEM_INSTRUCTION },
        { role: "user", content: prompt },
      ],
      temperature: 0.1,
      max_tokens: 150,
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
    return null;
  }
};

/* ==================== SESSION GENERATION ==================== */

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
  const codingCount = interviewType === "general" ? 0 : 0;

  const verbalCount = maxQuestions - codingCount;

  const contextBlock = buildInterviewContextBlock({
    interviewType,
    jobTitle,
    jobDescription,
    experienceLevel,
    skills,
    candidateContext,
    companyName,
  });

  const seed = crypto.randomBytes(8).toString("hex");

  // ==================== VERBAL QUESTIONS ====================
  const verbalPrompt = `${WORLD_CLASS_INTERVIEWER_SYSTEM}
${JSON_ONLY_SYSTEM_INSTRUCTION}

Generate ${verbalCount} high-quality, unique verbal interview questions.

Return ONLY JSON:
{
  "questions": [
    {
      "questionNumber": 1,
      "focus": "string",
      "questionText": "spoken natural question ending with ?"
    }
  ]
}`;

  let rawVerbal = [];
  try {
    const verbalResponse = await interviewGeminiChat({
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: verbalPrompt },
        { role: "user", content: `${contextBlock}\nSeed: ${seed}` },
      ],
      temperature: 0.9,
      max_tokens: 1600,
    });

    const verbalData = safeJsonParse(verbalResponse.choices[0].message.content);
    rawVerbal = verbalData.questions || [];
  } catch (err) {
    console.error("[generateInterviewSession] Verbal question generation failed:", err.message);
  }

  const verbalQuestions = ensureVerbalQuestionCount(
    rawVerbal.map((q, i) =>
      buildVerbalQuestion(q.questionText || q.question || "", i),
    ),
    verbalCount,
  );

  // ==================== CODING QUESTIONS ====================
  let codingQuestions = [];
  if (codingCount > 0) {
    const codingPrompt = `${JSON_ONLY_SYSTEM_INSTRUCTION}
Generate ${codingCount} real coding problem(s) in raw ${skills.includes("python") ? "Python" : "JavaScript"}.

Rules:
- Pure algorithmic / data structure problem
- NO framework-specific code (no React, no Express, etc.)
- Clear problem statement + constraints
- 2-3 strong test cases
- Include starter code

Return valid JSON only.`;

    const codingResponse = await interviewGeminiChat({
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: codingPrompt },
        { role: "user", content: contextBlock },
      ],
      temperature: 0.75,
      max_tokens: 2200,
    });

    const codingData = safeJsonParse(codingResponse.choices[0].message.content);
    const rawCoding = codingData.questions || [];

    codingQuestions = rawCoding.map((q, i) => ({
      questionId: `cq-${i + 1}-${crypto.randomBytes(4).toString("hex")}`,
      type: "code-solving",
      questionText: q.questionText || "Now I have a coding challenge for you.",
      problemStatement: q.problemStatement || "",
      language: q.language || "javascript",
      initialCode: q.initialCode || "",
      testCases: q.testCases || [],
      status: "pending",
      startedAt: null,
      completedAt: null,
      evaluation: null,
    }));
  }

  const questions = [...verbalQuestions, ...codingQuestions];

  const session = await InterviewSession.findOneAndUpdate(
    { interviewId },
    {
      interviewId,
      questions,
      currentQuestionId: questions[0]?.questionId,
    },
    { upsert: true, new: true },
  );

  console.log(
    `[InterviewSession] Generated ${questions.length} questions for ${interviewId}`,
  );
  return session;
};

/**
 * Generate the opening question for an interview (question #1).
 * Uses the job/candidate context so the first question feels tailored,
 * falls back to the static question bank if the LLM call fails.
 */
const generateOpeningQuestion = async ({
  interviewType,
  jobTitle,
  jobDescription,
  experienceLevel,
  skills,
  candidateContext,
  companyName,
}) => {
  const contextBlock = buildInterviewContextBlock({
    interviewType,
    jobTitle,
    jobDescription,
    experienceLevel,
    skills,
    candidateContext,
    companyName,
  });

  const prompt = `${contextBlock}

Write the FIRST main question of this interview.
- One question only, spoken aloud to the candidate.
- Warm but professional, tailored to the role/skills above.
- Open-ended (invites a story or walkthrough, not yes/no).
- End with "?"

Return ONLY JSON: {"content":"..."}`;

  const response = await interviewGeminiChat({
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: `${WORLD_CLASS_INTERVIEWER_SYSTEM}\n${JSON_ONLY_SYSTEM_INSTRUCTION} One opening interview question.`,
      },
      { role: "user", content: prompt },
    ],
    temperature: 0.7,
    max_tokens: 150,
  });

  const data = safeJsonParse(response.choices[0].message.content);
  const content = sanitizeSpokenContent(data.content || "");
  if (!content || !content.includes("?")) {
    throw new Error("EMPTY_OPENING_QUESTION");
  }
  return content;
};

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
  let session = await InterviewSession.findOne({ interviewId });

  if (!session?.questions?.length) {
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

  const firstQuestion = session.questions[0];
  if (!firstQuestion) throw new Error("No questions generated");

  let openingQuestionText = firstQuestion.questionText;
  try {
    openingQuestionText = await generateOpeningQuestion({
      interviewType,
      jobTitle,
      jobDescription,
      experienceLevel,
      skills,
      companyName,
      candidateContext: {
        ...candidateContext,
        skills: skills.length ? skills : candidateContext.skills,
      },
    });
  } catch (err) {
    console.warn(
      "[generateInterviewGreeting] Opening question fallback:",
      err.message,
    );
    if (!openingQuestionText?.trim()) {
      openingQuestionText = getFallbackInterviewQuestion(1);
    }
  }

  if (openingQuestionText !== firstQuestion.questionText) {
    await InterviewSession.updateOne(
      { interviewId, "questions.questionId": firstQuestion.questionId },
      { $set: { "questions.$.questionText": openingQuestionText } },
    );
  }

  // Mark first question active
  await InterviewSession.updateOne(
    { interviewId, "questions.questionId": firstQuestion.questionId },
    {
      $set: {
        "questions.$.status": "active",
        "questions.$.startedAt": new Date(),
        currentQuestionId: firstQuestion.questionId,
      },
    },
  );

  const firstName = candidateName?.split(" ")[0] || "there";
  const content = sanitizeSpokenContent(
    `Hello ${firstName}, I'm your AI interviewer from ${companyName}. ` +
      `This is a ${interviewTypeLabel(interviewType)} with ${settings?.maxQuestions || 5} questions. ` +
      `Let's begin. ${openingQuestionText}`,
  );

  return {
    content,
    questionNumber: 1,
    totalPlanned: settings?.maxQuestions || 5,
    currentQuestionId: firstQuestion.questionId,
    difficulty: getInterviewDifficultyProfile(interviewType, experienceLevel)
      .rigor,
  };
};

/* ==================== MAIN RESPONSE LOGIC ==================== */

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

  const state = parseInterviewState(messages);
  const mainQuestionsAsked = questionsAsked || state.mainQuestionCount || 1;

  const session = await InterviewSession.findOne({ interviewId });

  // 1. Repeat request
  if (state.wantsRepeat) {
    const currentQ = session?.questions[mainQuestionsAsked - 1];
    return {
      content: `Sure. ${currentQ?.questionText || state.lastMainQuestionText}`,
      action: "repeat",
      questionNumber: mainQuestionsAsked,
    };
  }

  // 2. Interview complete
  if (mainQuestionsAsked >= maxQuestions) {
    return {
      content: getPromptEndMessage(candidateName),
      action: "prompt_end",
      questionNumber: mainQuestionsAsked,
    };
  }

  // 3. Skip
  if (state.wantsSkip) {
    const nextQ = session?.questions[mainQuestionsAsked];
    if (!nextQ)
      return {
        content: getPromptEndMessage(candidateName),
        action: "prompt_end",
      };

    await markQuestionActive(interviewId, nextQ.questionId);
    return buildNextQuestionResponse(
      nextQ,
      mainQuestionsAsked,
      "candidate_skip",
    );
  }

  // 4. Follow-up on weak answer
  if (
    followUpEnabled &&
    state.followUpsOnCurrent < maxFollowUps &&
    state.isLowEffort
  ) {
    const followUpContent = await generateFollowUp({
      currentQuestion: state.lastMainQuestionText,
      candidateAnswer: state.lastCandidateText,
    });
    return {
      content: followUpContent,
      action: "followup",
      questionNumber: mainQuestionsAsked,
    };
  }

  // 5. Next question
  const nextQ = session?.questions[mainQuestionsAsked];
  if (!nextQ) {
    return {
      content: getPromptEndMessage(candidateName),
      action: "prompt_end",
    };
  }

  await markQuestionActive(interviewId, nextQ.questionId);
  return buildNextQuestionResponse(
    nextQ,
    mainQuestionsAsked,
    "answer_accepted_next_question",
  );
};

/* ==================== HELPERS ==================== */

function buildNextQuestionResponse(nextQ, currentCount, reason) {
  const ack = ["Got it.", "Thank you.", "Understood.", "Good."][
    Math.floor(Math.random() * 4)
  ];

  if (nextQ.type === "code-solving") {
    return {
      content: `${ack} ${nextQ.questionText}`,
      action: "next_question",
      questionNumber: currentCount + 1,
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

async function generateFollowUp({ currentQuestion, candidateAnswer }) {
  const prompt = `Generate ONE short, encouraging follow-up question.

Original Question: ${currentQuestion}
Candidate Answer: ${candidateAnswer}

Return JSON: {"content": "string"}`;

  try {
    const res = await interviewGeminiChat({
      response_format: { type: "json_object" },
      messages: [{ role: "user", content: prompt }],
      temperature: 0.7,
    });
    const data = safeJsonParse(res.choices[0].message.content);
    return data.content || "Could you elaborate with a specific example?";
  } catch {
    return "Could you give me a concrete example from your experience?";
  }
}

/* ==================== FINAL ANALYSIS ==================== */

export const generateConversationAnalysis = async ({
  candidateName,
  jobTitle,
  experienceLevel,
  messages,
  settings,
  skills = [],
  jobDescription = "",
  jobMode = "",
  jobWorkType = "",
  jobType = "",
  codeTasksSummary = "",
  interviewType = "",
}) => {
  // What: one continuous transcript. Why: holistic hire signal, not per-turn /10 marks.
  const transcript = messages
    .map(
      (m) => `${m.role === "ai" ? "Interviewer" : "Candidate"}: ${m.content}`,
    )
    .join("\n\n");

  const skillsHint =
    Array.isArray(skills) && skills.length
      ? `Required skills: ${skills.join(", ")}`
      : "";
  const levelHint = experienceLevel
    ? `Experience level expected: ${experienceLevel}`
    : "";
  const customPrompt = settings?.customPrompt
    ? String(settings.customPrompt).trim()
    : "";
  const autoRejectAt =
    typeof settings?.autoRejectThreshold === "number"
      ? settings.autoRejectThreshold
      : null;
  const autoShortlistAt =
    typeof settings?.autoShortlistThreshold === "number"
      ? settings.autoShortlistThreshold
      : null;

  const prompt = `You are a principal hiring bar-raiser writing the definitive interview report for a recruiter deciding on THIS role.

Candidate: ${candidateName}
Role: ${jobTitle || "Interview"}
Interview type: ${interviewType || "job interview"}
${levelHint}
${jobType ? `Job category: ${jobType}` : ""}
${jobWorkType ? `Work type: ${jobWorkType}` : ""}
${jobMode ? `Work mode: ${jobMode}` : ""}
${skillsHint}
${jobDescription ? `FULL JOB DESCRIPTION:\n${jobDescription}` : ""}
${customPrompt ? `COMPANY FINAL-ANALYSER INSTRUCTIONS (must follow):\n${customPrompt}` : ""}
${autoRejectAt != null ? `Company auto-reject threshold: ${autoRejectAt}/100` : ""}
${autoShortlistAt != null ? `Company auto-shortlist threshold: ${autoShortlistAt}/100` : ""}

FULL INTERVIEW TRANSCRIPT (analyse the whole conversation as one performance):
${transcript || "(empty)"}
${codeTasksSummary ? `\nCODE REVIEW EXERCISES DURING INTERVIEW:\n${codeTasksSummary}` : ""}

Rules:
- Judge fit ONLY against this job's description, skills, and seniority — not a generic interview rubric.
- Be specific: quote or paraphrase what the candidate said; never invent answers.
- Do NOT score individual turns. Produce one holistic assessment.
- Empty arrays are not allowed when the transcript has evidence.
- summary must be a clear 4–6 sentence recruiter-facing narrative of how the interview went and whether they fit the role.

Return ONLY valid JSON with this exact shape:
{
  "overallScore": number 0-100,
  "communicationScore": number 0-100,
  "technicalScore": number 0-100,
  "matchScore": number 0-100,
  "summary": "4-6 sentence hiring summary for the recruiter covering performance vs job needs",
  "strengths": ["at least 2 concrete strengths grounded in the transcript"],
  "weaknesses": ["at least 2 concrete gaps vs this job"],
  "greenFlags": ["positive hiring signals observed"],
  "redFlags": ["risks, evasiveness, lack of depth, jailbreak attempts — empty array only if none"],
  "recommendation": "strong_yes" | "yes" | "neutral" | "no" | "strong_no",
  "feedback": "1 short paragraph the recruiter can share internally"
}

Scoring guide (align recommendation with overallScore):
- 80-100: clear hire / strong_yes
- 65-79: lean hire / yes
- 50-64: mixed / neutral
- 35-49: lean no / no
- 0-34: clear no / strong_no`;

  const response = await interviewGeminiChat({
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: JSON_ONLY_SYSTEM_INSTRUCTION },
      { role: "user", content: prompt },
    ],
    temperature: 0.25,
    max_tokens: 4096,
    model: VERTEX_ANALYSIS_MODEL,
  });

  const data = safeJsonParse(response.choices[0].message.content) || {};
  const clamp = (n, fallback = 0) =>
    Math.min(100, Math.max(0, Number(n) ?? fallback));

  const allowedRec = ["strong_yes", "yes", "neutral", "no", "strong_no"];
  const recommendation = allowedRec.includes(data.recommendation)
    ? data.recommendation
    : "neutral";

  return {
    overallScore: clamp(data.overallScore, 0),
    communicationScore: clamp(data.communicationScore, 0),
    technicalScore: clamp(data.technicalScore, 0),
    matchScore: clamp(data.matchScore, data.overallScore ?? 0),
    summary: data.summary || "",
    strengths: Array.isArray(data.strengths) ? data.strengths : [],
    weaknesses: Array.isArray(data.weaknesses) ? data.weaknesses : [],
    greenFlags: Array.isArray(data.greenFlags) ? data.greenFlags : [],
    redFlags: Array.isArray(data.redFlags) ? data.redFlags : [],
    recommendation,
    feedback: data.feedback || "",
  };
};
