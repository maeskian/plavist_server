import {
  geminiGenerateStructuredJson,
  RESUME_ANALYSIS_JSON_SCHEMA,
  RESUME_TRUST_ANALYSIS_JSON_SCHEMA,
  VERTEX_ANALYSIS_MODEL,
  VERTEX_RESUME_TRUST_LOCATION,
} from "./vertexGemini.service.js";
import { VERTEX_RESUME_TRUST_MODEL } from "../config/vertexModels.config.js";

const VALID_LEVELS = [
  "internship",
  "entry-level",
  "associate",
  "mid-level",
  "senior-level",
];

function clampScore(n, fallback = 0) {
  const num = Number(n);
  if (Number.isNaN(num)) return fallback;
  return Math.min(100, Math.max(0, Math.round(num)));
}

function mapFlatToNested(raw) {
  if (!raw || typeof raw !== "object") return raw;
  if (raw.aiResumeToJobAnalysis) return raw;
  return {
    ...raw,
    aiResumeToJobAnalysis: {
      aiScore: raw.aiScore,
      jobRelevanceScore: raw.jobRelevanceScore,
      jobMatchScore: raw.jobMatchScore,
    },
  };
}

/** Normalize Gemini output only — no heuristic fill. Throws if invalid. */
export function normalizeResumeAnalysisResult(raw) {
  const data = mapFlatToNested(raw);
  if (!data || typeof data !== "object") {
    throw new Error("Invalid resume analysis JSON from Gemini");
  }

  const nested = data.aiResumeToJobAnalysis || {};
  const aiScore = clampScore(nested.aiScore ?? data.aiScore, NaN);
  const jobRelevanceScore = clampScore(
    nested.jobRelevanceScore ?? data.jobRelevanceScore,
    NaN,
  );
  const jobMatchScore = clampScore(
    nested.jobMatchScore ?? data.jobMatchScore,
    NaN,
  );

  if (
    Number.isNaN(aiScore) ||
    Number.isNaN(jobRelevanceScore) ||
    Number.isNaN(jobMatchScore)
  ) {
    throw new Error("Resume analysis missing required scores");
  }

  const extractedSkills = Array.isArray(data.extractedSkills)
    ? [
        ...new Set(
          data.extractedSkills
            .map((s) => String(s).toLowerCase().trim())
            .filter(Boolean),
        ),
      ]
    : [];

  const experienceLevel = VALID_LEVELS.includes(data.experienceLevel)
    ? data.experienceLevel
    : "entry-level";

  const extractedExperience = String(data.extractedExperience || "")
    .trim()
    .slice(0, 200);

  return {
    extractedSkills,
    experienceLevel,
    extractedExperience,
    aiResumeToJobAnalysis: { aiScore, jobRelevanceScore, jobMatchScore },
    analysisMethod: "ai",
  };
}

function buildAnalysisPrompt(
  title,
  description,
  experienceLevel,
  skills,
  extractedText,
) {
  const jobSkills = Array.isArray(skills) ? skills.join(", ") : skills;
  const resumeSnippet = String(extractedText || "").slice(0, 6000);
  const jobDesc = String(description || "").slice(0, 1500);

  return `Score this resume against the job. Keep extractedExperience under 120 characters, single line, no quotes. Return complete valid JSON only.

JOB TITLE: ${title}
JOB EXPERIENCE LEVEL: ${experienceLevel}
REQUIRED SKILLS: ${jobSkills}
JOB DESCRIPTION (excerpt): ${jobDesc}

RESUME TEXT:
${resumeSnippet}`;
}

/**
 * Resume vs job analysis — Gemini only. Retries on failure; never heuristic.
 */
export const aiResumeAnalysis = async (
  title,
  description,
  experienceLevel,
  skills,
  extractedText,
) => {
  if (!String(extractedText || "").trim()) {
    throw new Error("Empty resume text — cannot run Gemini analysis");
  }

  const prompt = buildAnalysisPrompt(
    title,
    description,
    experienceLevel,
    skills,
    extractedText,
  );

  console.log("[AiResumeAnalysis] Starting structured analysis", {
    model: VERTEX_ANALYSIS_MODEL,
    resumeChars: String(extractedText).length,
    jobTitle: title,
  });

  const raw = await geminiGenerateStructuredJson({
    model: VERTEX_ANALYSIS_MODEL,
    systemInstruction:
      "You are a resume scoring API. Return complete JSON matching the schema exactly. Skills must be lowercase. Scores are integers 0-100. Never truncate the JSON.",
    userPrompt: prompt,
    responseJsonSchema: RESUME_ANALYSIS_JSON_SCHEMA,
    temperature: 0.1,
    maxOutputTokens: 4096,
    retries: 2,
  });

  const normalized = normalizeResumeAnalysisResult(raw);

  console.log("[AiResumeAnalysis] Completed", {
    method: normalized.analysisMethod,
    aiScore: normalized.aiResumeToJobAnalysis.aiScore,
    jobMatchScore: normalized.aiResumeToJobAnalysis.jobMatchScore,
    skillCount: normalized.extractedSkills.length,
  });

  return normalized;
};

function detail(score, justification, fallbackScore = 0) {
  return {
    score: clampScore(score, fallbackScore),
    justification: String(
      justification || "Insufficient evidence in resume.",
    ).slice(0, 400),
  };
}

/**
 * Recruiter trust analysis → ApplicationAnalysis.
 * Uses gemini-3.1-flash-lite on global (or VERTEX_RESUME_TRUST_LOCATION).
 */
export const aiResumeTrustAnalysis = async ({
  resumeText,
  jobTitle,
  jobDescription,
  jobSkills = [],
  companyName = "",
  companySize = "",
  companyIndustry = "",
  companyDescription = "",
}) => {
  if (!String(resumeText || "").trim()) {
    throw new Error("Empty resume text — cannot run trust analysis");
  }

  const resumeSnippet = String(resumeText).slice(0, 8000);
  const skills = Array.isArray(jobSkills) ? jobSkills.join(", ") : jobSkills;

  const prompt = `You are a senior technical recruiter. Score this resume with evidence-based trust metrics a hiring manager can rely on.

HIRING COMPANY: ${companyName || "Unknown"}
COMPANY SIZE: ${companySize || "Unknown"}
INDUSTRY: ${companyIndustry || "Unknown"}
COMPANY CONTEXT: ${String(companyDescription || "").slice(0, 600)}

JOB TITLE: ${jobTitle || "Unknown"}
JOB SKILLS: ${skills || "Not specified"}
JOB DESCRIPTION: ${String(jobDescription || "").slice(0, 1200)}

RESUME:
${resumeSnippet}

SCORE RUBRICS (integers 0–100, cite resume evidence in each justification):

1) impactScore — density of numbers/results vs duty-only bullets.
   0 = no metrics; 50 = sparse/vague metrics; 100 = clear action→result metrics across roles.

2) progressionScore — title trajectory, longevity, promotions.
   0 = regressive/unexplained gaps clashes; 50 = flat lateral 7+ years; 100 = clear vertical/accelerated growth.

3) skillDepthScore — skills list vs work-history proof (anti keyword-stuffing).
   0 = skills only in summary; 50 = mentioned passively; 100 = each vital skill backed by project/execution narrative.

4) environmentFitScore — candidate company archetypes vs hiring company size/pace.
   0 = total mismatch (e.g. only mega-corp → chaotic pre-seed); 50 = mixed; 100 = mirrored environment/stage.

5) credibilityScore — structural truthfulness.
   0 = overlapping FT timelines, template copy, logical fallacies; 100 = chronological, cohesive, unique voice.

overallTrustScore = balanced aggregate of the five (not a naive average if one score is catastrophic).
executiveSummary = 2–3 sentences a recruiter can trust for a hire/no-hire skim.`;

  console.log("[AiResumeTrust] Starting", {
    model: VERTEX_RESUME_TRUST_MODEL,
    location: VERTEX_RESUME_TRUST_LOCATION,
  });

  const raw = await geminiGenerateStructuredJson({
    model: VERTEX_RESUME_TRUST_MODEL,
    location: VERTEX_RESUME_TRUST_LOCATION,
    allowModelFallback: false, // never silently swap to 2.5 — fix region/model instead
    systemInstruction:
      "You are a recruiter trust-scoring API. Return complete JSON matching the schema exactly. Justifications must reference resume evidence. Scores are integers 0-100.",
    userPrompt: prompt,
    responseJsonSchema: RESUME_TRUST_ANALYSIS_JSON_SCHEMA,
    temperature: 0.15,
    maxOutputTokens: 4096,
    retries: 2,
  });

  const impact = detail(raw.impactScore, raw.impactJustification);
  const progression = detail(
    raw.progressionScore,
    raw.progressionJustification,
  );
  const skillDepth = detail(raw.skillDepthScore, raw.skillDepthJustification);
  const environmentFit = detail(
    raw.environmentFitScore,
    raw.environmentFitJustification,
  );
  const credibility = detail(
    raw.credibilityScore,
    raw.credibilityJustification,
  );

  const avg = Math.round(
    (impact.score +
      progression.score +
      skillDepth.score +
      environmentFit.score +
      credibility.score) /
      5,
  );

  const result = {
    impactScore: impact,
    progressionScore: progression,
    skillDepthScore: skillDepth,
    environmentFitScore: environmentFit,
    credibilityScore: credibility,
    overallTrustScore: clampScore(raw.overallTrustScore, avg),
    executiveSummary: String(
      raw.executiveSummary ||
        "Trust analysis completed from resume evidence.",
    ).slice(0, 600),
  };

  console.log("[AiResumeTrust] Completed", {
    overallTrustScore: result.overallTrustScore,
  });

  return result;
};
