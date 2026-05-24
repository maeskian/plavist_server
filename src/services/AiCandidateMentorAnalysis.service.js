import { geminiGenerateJsonWithGrounding } from "./vertexGemini.service.js";
import { VERTEX_ANALYSIS_MODEL } from "../config/vertexModels.config.js";

const INTERVIEW_TYPE_LABELS = {
  general: "General Skills Interview",
  skill_based: "Skill Assessment Interview",
  job_specific: "Job Interview",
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
Use Google Search to find REAL, mostly FREE learning resources (official docs, YouTube tutorials, free courses, articles) for each weakness area.

${hideOutcome ? "Do NOT mention pass/fail, hiring decision, or whether they got the job. Frame this as personalized feedback to help them grow." : "You may reference their performance level but focus on coaching, not rejection."}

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

  return geminiGenerateJsonWithGrounding({
    userPrompt: prompt,
    systemInstruction:
      "Return ONLY valid JSON. learningResources must use real URLs from web search. Prefer free resources.",
    model: VERTEX_ANALYSIS_MODEL,
    temperature: 0.35,
    maxOutputTokens: 8192,
  });
};

/** Business rules for whether and how to generate mentor analysis. */
export const getMentorAnalysisPolicy = ({
  interviewType,
  passed,
  overallScore,
}) => {
  switch (interviewType) {
    case "general":
      return {
        shouldGenerate: true,
        unlockPriceInr: 20,
        requiresPayment: true,
        hideOutcome: false,
        isUnlocked: false,
      };
    case "skill_based":
      return {
        shouldGenerate: true,
        unlockPriceInr: 50,
        requiresPayment: true,
        hideOutcome: false,
        isUnlocked: false,
      };
    case "job_specific":
      if (passed) {
        return { shouldGenerate: false };
      }
      return {
        shouldGenerate: true,
        unlockPriceInr: 0,
        requiresPayment: false,
        hideOutcome: true,
        isUnlocked: true,
      };
    default:
      return { shouldGenerate: false };
  }
};
