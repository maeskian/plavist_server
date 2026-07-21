// Vertex Gemini model IDs from env with sensible defaults per use case.
export const VERTEX_FAST_MODEL =
  process.env.VERTEX_GEMINI_FAST_MODEL ||
  process.env.VERTEX_GEMINI_MODEL ||
  "gemini-2.5-flash-lite";

export const VERTEX_TEXT_MODEL =
  process.env.VERTEX_GEMINI_MODEL || "gemini-2.5-flash";

export const VERTEX_TEXT_MODEL_FALLBACK =
  process.env.VERTEX_GEMINI_MODEL_FALLBACK || "gemini-2.5-flash";

export const VERTEX_ANALYSIS_MODEL =
  process.env.VERTEX_GEMINI_ANALYSIS_MODEL || "gemini-2.5-flash";

export const VERTEX_RESUME_TRUST_MODEL =
  process.env.VERTEX_GEMINI_RESUME_TRUST_MODEL || "gemini-3.1-flash-lite";

export const VERTEX_TTS_MODEL =
  process.env.VERTEX_GEMINI_TTS_MODEL || "gemini-2.5-flash-tts";
