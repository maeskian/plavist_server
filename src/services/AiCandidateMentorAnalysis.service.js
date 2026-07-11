import { geminiGenerateJson } from "./vertexGemini.service.js";
import { normalizeMentorReportData } from "../utils/mentorReportNormalize.utils.js";
import { VERTEX_ANALYSIS_MODEL } from "../config/vertexModels.config.js";
import { MENTOR_UNLOCK_PRICES_INR } from "../helpers/mentorAnalysis.constants.js";

const INTERVIEW_TYPE_LABELS = {
  general: "General Skills Interview",
  skill_based: "Skill Assessment Interview",
  job_specific: "Job Interview",
  coding: "Coding Interview",
  verbal: "Verbal Interview",
};

const buildTranscript = (messages) =>
  messages
    .map((m) => {
      const label = m.role === "ai" ? "Interviewer" : "Candidate";
      let line = `${label}: ${m.content}`;
      if (m.evaluation) {
        line += `\n  [Scores: relevance=${m.evaluation.relevance}, depth=${m.evaluation.depth}, clarity=${m.evaluation.clarity}, overall=${m.evaluation.overall}]`;
      }
      return line;
    })
    .join("\n\n");

/**
 * Generate a candidate-facing mentor report (teacher tone, not HR hiring lens).
 */
export const generateCandidateMentorAnalysis = async ({
  candidateName,
  interviewType,
  jobTitle,
  skills = [],
  messages,
  hideOutcome = false,
}) => {
  const transcript = buildTranscript(messages);
  const typeLabel = INTERVIEW_TYPE_LABELS[interviewType] || "Interview";
  const skillsHint =
    skills.length > 0 ? `Skills assessed: ${skills.join(", ")}.` : "";

  const prompt = `You are an experienced career mentor and interview coach helping a candidate grow — NOT a hiring manager deciding pass/fail.

Candidate: ${candidateName}
Interview type: ${typeLabel}
Context: ${jobTitle || typeLabel}
${skillsHint}

FULL INTERVIEW TRANSCRIPT:
${transcript}

Write a deep, personalized mentor analysis worth paying for. Be specific — quote or paraphrase what the candidate actually said.
Include REAL, mostly FREE learning resources (official docs, YouTube, free courses, reputable articles) with valid https URLs.

${hideOutcome ? "Do NOT mention pass/fail, hiring decision, or whether they got the job. Frame this as personalized feedback to help them grow." : "You may reference their performance level but focus on coaching, not rejection."}

CRITICAL JSON RULES:
- Return ONE JSON object only (no markdown fences).
- Use double quotes for all keys and string values.
- learningResources, whatWentWell, areasToImprove, actionPlan, questionByQuestion, highlights, practicePrompts, interviewTips MUST be JSON arrays — never stringify an array into a single string field.

Return ONLY valid JSON:
{
  "executiveSummary": "2-3 sentence overview for preview",
  "highlights": ["3 short teaser bullets for locked preview"],
  "mentorLetter": "Warm personal letter (3-4 paragraphs) addressing the candidate by first name",
  "overallScore": number 0-100,
  "scoreBreakdown": {
    "communication": number 0-100,
    "technical": number 0-100,
    "confidence": number 0-100,
    "structure": number 0-100
  },
  "whatWentWell": [
    { "title": "string", "detail": "string", "exampleFromInterview": "string" }
  ],
  "areasToImprove": [
    { "title": "string", "detail": "string", "exampleFromInterview": "string", "impact": "string" }
  ],
  "questionByQuestion": [
    { "question": "string", "yourAnswer": "brief summary", "feedback": "string", "score": number 0-100 }
  ],
  "actionPlan": [
    { "priority": "high|medium|low", "task": "string", "timeframe": "string e.g. This week" }
  ],
  "learningResources": [
    { "title": "string", "url": "https://...", "type": "video|article|course|docs", "whyRecommended": "string", "isFree": true }
  ],
  "practicePrompts": ["3-5 practice interview questions tailored to their weak areas"],
  "interviewTips": ["5 specific tips based on THIS interview performance"]
}`;

  const raw = await geminiGenerateJson({
    userPrompt: prompt,
    systemInstruction:
      "Return ONLY valid JSON. learningResources must be an array of objects with real https URLs. Prefer free resources.",
    model: VERTEX_ANALYSIS_MODEL,
    temperature: 0.35,
    maxOutputTokens: 8192,
  });

  return normalizeMentorReportData(raw);
};

/** Business rules for whether and how to generate mentor analysis. */
export const getMentorAnalysisPolicy = ({
  interviewType,
  passed,
  overallScore,
}) => {
  // Always generate mentor feedback so candidates can improve.
  const normalized =
    interviewType === "skill_based"
      ? "skill_based"
      : interviewType === "general"
        ? "general"
        : "job_specific"; // coding | verbal | job_specific

  if (normalized === "general") {
    return {
      shouldGenerate: true,
      unlockPriceInr: MENTOR_UNLOCK_PRICES_INR.general,
      requiresPayment: false,
      hideOutcome: false,
      isUnlocked: true,
    };
  }

  if (normalized === "skill_based") {
    return {
      shouldGenerate: true,
      unlockPriceInr: MENTOR_UNLOCK_PRICES_INR.skill_based,
      requiresPayment: true,
      hideOutcome: false,
      isUnlocked: false,
    };
  }

  return {
    shouldGenerate: true,
    unlockPriceInr: MENTOR_UNLOCK_PRICES_INR.job_specific,
    requiresPayment: true,
    hideOutcome: !passed,
    isUnlocked: false,
  };
};
