// Generates recruiter-facing holistic interview analysis from a full transcript.

import {
  geminiGenerateJson,
  JSON_ONLY_SYSTEM_INSTRUCTION,
  VERTEX_ANALYSIS_MODEL,
} from "./vertexGemini.service.js";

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

  const data =
    (await geminiGenerateJson({
      userPrompt: prompt,
      systemInstruction: JSON_ONLY_SYSTEM_INSTRUCTION,
      temperature: 0.25,
      maxOutputTokens: 4096,
      model: VERTEX_ANALYSIS_MODEL,
    })) || {};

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
