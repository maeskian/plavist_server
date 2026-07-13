export const VERTEX_FAST_MODEL =
  process.env.VERTEX_GEMINI_FAST_MODEL ||
  process.env.VERTEX_GEMINI_MODEL ||
  "gemini-2.5-flash-lite";

export const VERTEX_TEXT_MODEL =
  process.env.VERTEX_GEMINI_MODEL || "gemini-2.5-flash";

export const VERTEX_TEXT_MODEL_FALLBACK =
  process.env.VERTEX_GEMINI_MODEL_FALLBACK || "gemini-2.5-flash";

/** Heavier reasoning: resume parsing, final interview report */
export const VERTEX_ANALYSIS_MODEL =
  process.env.VERTEX_GEMINI_ANALYSIS_MODEL || "gemini-2.5-flash";

/** Recruiter trust scores on ApplicationAnalysis */
export const VERTEX_RESUME_TRUST_MODEL =
  process.env.VERTEX_GEMINI_RESUME_TRUST_MODEL || "gemini-3.1-flash-lite";

export const VERTEX_TTS_MODEL =
  process.env.VERTEX_GEMINI_TTS_MODEL || "gemini-2.5-flash-tts";

/** Skip extra LLM pass that rewrites bank questions (saves ~1–3s per turn). */
export const INTERVIEW_POLISH_SPOKEN =
  process.env.INTERVIEW_POLISH_SPOKEN === "true";

/**
 * Use LLM for per-answer scoring. Default false = fast heuristics (final analysis still uses LLM).
 * Set true if you need nuanced scores on every turn.
 */
export const INTERVIEW_LLM_SCORING =
  process.env.INTERVIEW_LLM_SCORING === "true";
