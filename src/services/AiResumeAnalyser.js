import {
  geminiGenerateStructuredJson,
  RESUME_ANALYSIS_JSON_SCHEMA,
  VERTEX_ANALYSIS_MODEL,
} from "./vertexGemini.service.js";
import {
  heuristicResumeAnalysis,
  extractSkillsFromResume,
  computeHeuristicScores,
  inferExperienceLevel,
  extractExperienceSummary,
} from "../utils/heuristicResumeAnalysis.utils.js";

const VALID_LEVELS = [
  "internship",
  "entry-level",
  "associate",
  "mid-level",
  "senior-level",
];

function clampScore(n, fallback = 50) {
  const num = Number(n);
  if (Number.isNaN(num)) return fallback;
  return Math.min(100, Math.max(0, Math.round(num)));
}

function buildContext(
  title,
  description,
  experienceLevel,
  skills,
  extractedText,
) {
  return {
    resumeText: String(extractedText || ""),
    jobTitle: String(title || ""),
    jobDescription: String(description || ""),
    jobExperienceLevel: experienceLevel || "entry-level",
    jobSkills: Array.isArray(skills) ? skills : skills ? [skills] : [],
  };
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

/** Normalize AI or loose-parsed output; fill gaps with heuristics. */
export function normalizeResumeAnalysisResult(raw, context) {
  const heuristic = heuristicResumeAnalysis(context);
  const data = mapFlatToNested(raw);

  if (!data || typeof data !== "object") {
    return { ...heuristic, analysisMethod: "heuristic" };
  }

  const nested = data.aiResumeToJobAnalysis || {};

  const aiScore = clampScore(
    nested.aiScore ?? data.aiScore,
    heuristic.aiResumeToJobAnalysis.aiScore,
  );
  const jobRelevanceScore = clampScore(
    nested.jobRelevanceScore ?? data.jobRelevanceScore,
    heuristic.aiResumeToJobAnalysis.jobRelevanceScore,
  );
  const jobMatchScore = clampScore(
    nested.jobMatchScore ?? data.jobMatchScore,
    heuristic.aiResumeToJobAnalysis.jobMatchScore,
  );

  let extractedSkills = Array.isArray(data.extractedSkills)
    ? [
        ...new Set(
          data.extractedSkills
            .map((s) => String(s).toLowerCase().trim())
            .filter(Boolean),
        ),
      ]
    : [];

  if (extractedSkills.length === 0) {
    extractedSkills = heuristic.extractedSkills;
  }

  const experienceLevel = VALID_LEVELS.includes(data.experienceLevel)
    ? data.experienceLevel
    : heuristic.experienceLevel;

  const extractedExperience =
    String(data.extractedExperience || "").trim() ||
    heuristic.extractedExperience;

  const aiLooksEmpty =
    aiScore <= 5 && jobMatchScore <= 5 && jobRelevanceScore <= 5;
  const scores = aiLooksEmpty
    ? heuristic.aiResumeToJobAnalysis
    : { aiScore, jobRelevanceScore, jobMatchScore };

  const usedHeuristicForScores = aiLooksEmpty;
  const usedHeuristicForSkills =
    extractedSkills.length === 0 ||
    (extractedSkills.length === heuristic.extractedSkills.length &&
      extractedSkills.every((s, i) => s === heuristic.extractedSkills[i]));

  return {
    extractedSkills,
    experienceLevel,
    extractedExperience,
    aiResumeToJobAnalysis: scores,
    analysisMethod:
      usedHeuristicForScores && usedHeuristicForSkills
        ? "heuristic"
        : usedHeuristicForScores || usedHeuristicForSkills
          ? "hybrid"
          : "ai",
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

  return `Score this resume against the job. Keep extractedExperience under 120 characters, single line, no quotes.

JOB TITLE: ${title}
JOB EXPERIENCE LEVEL: ${experienceLevel}
REQUIRED SKILLS: ${jobSkills}
JOB DESCRIPTION (excerpt): ${jobDesc}

RESUME TEXT:
${resumeSnippet}`;
}

/**
 * Resume vs job analysis — single structured Gemini call, heuristic fallback.
 * Set RESUME_AI_DEBUG=true in .env to log raw model output.
 */
export const aiResumeAnalysis = async (
  title,
  description,
  experienceLevel,
  skills,
  extractedText,
) => {
  const context = buildContext(
    title,
    description,
    experienceLevel,
    skills,
    extractedText,
  );

  const heuristic = heuristicResumeAnalysis(context);

  if (!context.resumeText.trim()) {
    console.warn("[AiResumeAnalysis] Empty resume text — heuristic only");
    return heuristic;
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
    resumeChars: context.resumeText.length,
    jobTitle: title,
  });

  try {
    const raw = await geminiGenerateStructuredJson({
      model: VERTEX_ANALYSIS_MODEL,
      systemInstruction:
        "You are a resume scoring API. Return JSON matching the schema exactly. Skills must be lowercase. Scores are integers 0-100.",
      userPrompt: prompt,
      responseJsonSchema: RESUME_ANALYSIS_JSON_SCHEMA,
      temperature: 0.1,
      maxOutputTokens: 1024,
    });

    const normalized = normalizeResumeAnalysisResult(raw, context);

    console.log("[AiResumeAnalysis] Completed", {
      method: normalized.analysisMethod,
      aiScore: normalized.aiResumeToJobAnalysis.aiScore,
      jobMatchScore: normalized.aiResumeToJobAnalysis.jobMatchScore,
      skillCount: normalized.extractedSkills.length,
    });

    return normalized;
  } catch (err) {
    console.error(
      "[AiResumeAnalysis] Structured call failed — heuristic fallback",
      {
        error: err.message,
        jobTitle: title,
      },
    );
    return heuristic;
  }
};

export {
  computeHeuristicScores,
  extractSkillsFromResume,
  inferExperienceLevel,
  extractExperienceSummary,
};
