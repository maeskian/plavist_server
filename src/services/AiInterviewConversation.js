// Generates recruiter-facing holistic interview analysis from a full transcript.

import {
  geminiGenerateJson,
  JSON_ONLY_SYSTEM_INSTRUCTION,
  VERTEX_ANALYSIS_MODEL,
} from "./vertexGemini.service.js";

const messageText = (m) => {
  const text = m.content ?? m.text;
  if (!String(text ?? "").trim()) {
    throw new Error("Transcript message missing text content");
  }
  return String(text);
};

const normalizeEvidenceItems = (items) => {
  if (!Array.isArray(items)) return [];
  return items.map((item) => {
    if (typeof item === "string") {
      return { point: item, evidence: "" };
    }
    if (item && typeof item === "object") {
      return {
        point: String(item.point || "").trim(),
        evidence: String(item.evidence || "").trim(),
      };
    }
    return { point: "", evidence: "" };
  }).filter((item) => item.point);
};

const clamp = (n, fallback = 0) =>
  Math.min(100, Math.max(0, Number(n) ?? fallback));

/**
 * Pass 1: neutral extraction of candidate claims — no scoring or judgment.
 */
export const generateTranscriptExtraction = async (transcript) => {
  const prompt = `Extract every technical or behavioral claim the candidate made during this interview, verbatim or closely paraphrased. Do not judge, score, or interpret quality — only extract what was said and in what context.

FULL INTERVIEW TRANSCRIPT:
${transcript || "(empty)"}

Return ONLY valid JSON with this exact shape:
{
  "claims": [
    {
      "topic": "string",
      "whatCandidateSaid": "string",
      "interviewerQuestion": "string"
    }
  ]
}`;

  const data =
    (await geminiGenerateJson({
      userPrompt: prompt,
      systemInstruction: JSON_ONLY_SYSTEM_INSTRUCTION,
      temperature: 0.15,
      maxOutputTokens: 4096,
      model: VERTEX_ANALYSIS_MODEL,
    })) || {};

  return {
    claims: Array.isArray(data.claims) ? data.claims : [],
  };
};

const buildJudgmentPrompt = ({
  candidateName,
  jobTitle,
  experienceLevel,
  interviewType,
  levelHint,
  jobType,
  jobWorkType,
  jobMode,
  skillsHint,
  jobDescription,
  customPrompt,
  autoRejectAt,
  autoShortlistAt,
  transcript,
  codeTasksSummary,
  extractedClaims,
}) => `You are a principal hiring bar-raiser writing the definitive interview report for a recruiter deciding on THIS role.

Candidate: ${candidateName}
Role: ${jobTitle || "Interview"}
Interview type: ${interviewType || "job interview"}
${levelHint}
CALIBRATION: This candidate is being evaluated at the ${experienceLevel || "stated"} level. Grade strictly against what is reasonable and expected for THIS level — do not apply senior-level depth expectations to a junior or entry-level candidate. A junior candidate who explains a concept correctly in simple, clear terms should score well even without deep architectural nuance, edge-case awareness, or systems-level tradeoffs. Absence of senior-level depth is NOT a red flag or weakness for a junior/entry-level/associate candidate — only flag genuine gaps relative to their stated level.
${jobType ? `Job category: ${jobType}` : ""}
${jobWorkType ? `Work type: ${jobWorkType}` : ""}
${jobMode ? `Work mode: ${jobMode}` : ""}
${skillsHint}
${jobDescription ? `FULL JOB DESCRIPTION:\n${jobDescription}` : ""}
${customPrompt ? `COMPANY FINAL-ANALYSER INSTRUCTIONS (must follow):\n${customPrompt}` : ""}
${autoRejectAt != null ? `Company auto-reject threshold: ${autoRejectAt}/100` : ""}
${autoShortlistAt != null ? `Company auto-shortlist threshold: ${autoShortlistAt}/100` : ""}

EXTRACTED CLAIMS (neutral factual record of what the candidate said — base technical scoring primarily on these):
${JSON.stringify(extractedClaims, null, 2)}

FULL INTERVIEW TRANSCRIPT (use for tone/communication context only; prefer EXTRACTED CLAIMS for technical scoring):
${transcript || "(empty)"}
${codeTasksSummary ? `\nCODE REVIEW EXERCISES DURING INTERVIEW:\n${codeTasksSummary}` : ""}

Rules:
- Base your scoring primarily on the EXTRACTED CLAIMS above, which are a neutral factual record of what the candidate said. Use the raw transcript only for additional tone/communication context.
- Judge fit ONLY against this job's description, skills, and seniority — not a generic interview rubric.
- Be specific: quote or paraphrase what the candidate said; never invent answers.
- Do NOT score individual turns. Produce one holistic assessment.
- Empty arrays are not allowed when the transcript has evidence.
- summary must be a clear 4–6 sentence recruiter-facing narrative of how the interview went and whether they fit the role.
- Every strength, weakness, greenFlag, and redFlag MUST include evidence linked to a specific transcript moment.

Return ONLY valid JSON with this exact shape:
{
  "overallScore": number 0-100,
  "communicationScore": number 0-100,
  "technicalScore": number 0-100,
  "matchScore": number 0-100,
  "summary": "4-6 sentence hiring summary for the recruiter covering performance vs job needs",
  "strengths": [{ "point": "short strength statement", "evidence": "paraphrase or short quote of the specific transcript moment that demonstrates this" }],
  "weaknesses": [{ "point": "...", "evidence": "..." }],
  "greenFlags": [{ "point": "...", "evidence": "..." }],
  "redFlags": [{ "point": "...", "evidence": "..." }],
  "followUpQuestions": ["2-3 specific things a human interviewer should probe further, grounded in ambiguous or incomplete moments from the transcript — not generic questions"],
  "recommendation": "strong_yes" | "yes" | "neutral" | "no" | "strong_no",
  "feedback": "1 short paragraph the recruiter can share internally"
}

Scoring guide (align recommendation with overallScore):
- 80-100: clear hire / strong_yes
- 65-79: lean hire / yes
- 50-64: mixed / neutral
- 35-49: lean no / no
- 0-34: clear no / strong_no`;

const runJudgmentPass = async (prompt) => {
  const data =
    (await geminiGenerateJson({
      userPrompt: prompt,
      systemInstruction: JSON_ONLY_SYSTEM_INSTRUCTION,
      temperature: 0.25,
      maxOutputTokens: 4096,
      model: VERTEX_ANALYSIS_MODEL,
    })) || {};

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
    strengths: normalizeEvidenceItems(data.strengths),
    weaknesses: normalizeEvidenceItems(data.weaknesses),
    greenFlags: normalizeEvidenceItems(data.greenFlags),
    redFlags: normalizeEvidenceItems(data.redFlags),
    followUpQuestions: Array.isArray(data.followUpQuestions)
      ? data.followUpQuestions.map((q) => String(q).trim()).filter(Boolean)
      : [],
    recommendation,
    feedback: data.feedback || "",
    needsHumanReview: false,
  };
};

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
      (m) =>
        `${m.role === "ai" ? "Interviewer" : "Candidate"}: ${messageText(m)}`,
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

  // Pass 1: extract claims without judgment
  const extractedClaims = await generateTranscriptExtraction(transcript);

  const promptArgs = {
    candidateName,
    jobTitle,
    experienceLevel,
    interviewType,
    levelHint,
    jobType,
    jobWorkType,
    jobMode,
    skillsHint,
    jobDescription,
    customPrompt,
    autoRejectAt,
    autoShortlistAt,
    transcript,
    codeTasksSummary,
    extractedClaims,
  };

  // Pass 2: judgment grounded primarily on extracted claims
  let result = await runJudgmentPass(buildJudgmentPrompt(promptArgs));

  // Borderline consistency check: re-run Pass 2 if score is in the 40–60 zone
  if (result.overallScore >= 40 && result.overallScore <= 60) {
    const second = await runJudgmentPass(buildJudgmentPrompt(promptArgs));
    const diff = Math.abs(result.overallScore - second.overallScore);
    if (diff > 15) {
      result = {
        ...result,
        overallScore: clamp(
          Math.round((result.overallScore + second.overallScore) / 2),
        ),
        needsHumanReview: true,
      };
    }
  }

  return result;
};
