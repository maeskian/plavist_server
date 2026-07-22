// Helpers to turn an Interviewer document into Gemini Live systemInstruction + connect config.
import { Modality } from "@google/genai";

/** Replace {{placeholders}} in the interviewer system instruction with live context. */
export const fillInterviewerInstruction = (template, ctx = {}) => {
  const map = {
    candidateName: ctx.candidateName || "the candidate",
    companyName: ctx.companyName || "the company",
    jobTitle: ctx.jobTitle || "the role",
    skills: Array.isArray(ctx.skills)
      ? ctx.skills.join(", ")
      : ctx.skills || "general",
    jobDescription: ctx.jobDescription || "Not specified",
    durationMinutes: String(ctx.durationMinutes ?? 14),
    questionCountMin: String(ctx.stageConfig?.questionCountMin ?? 5),
    questionCountMax: String(ctx.stageConfig?.questionCountMax ?? 10),
    reviewCount: String(ctx.stageConfig?.reviewCount ?? 2),
    codeReviewsRemaining: String(ctx.codeReviewsRemaining ?? 0),
  };

  return String(template || "").replace(/\{\{(\w+)\}\}/g, (_, key) =>
    key in map ? map[key] : "",
  );
};

/**
 * Build ai.live.connect `config` from Interviewer + runtime bits.
 * Includes: audio modalities, transcriptions, tools, voice, VAD,
 * context window compression, and session resumption (per Gemini Live docs).
 */
export const buildLiveConnectConfig = ({
  interviewer,
  systemInstruction,
  resumptionHandle = null,
}) => {
  const lc = interviewer.liveConfig || {};
  const compression = lc.contextWindowCompression || {};

  const config = {
    responseModalities: [Modality.AUDIO],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    systemInstruction,
    speechConfig: {
      voiceConfig: {
        prebuiltVoiceConfig: {
          voiceName: interviewer.voiceName || "Puck",
        },
      },
    },
    // VAD tuned for natural pauses (docs recommend ~500–800ms silence)
    realtimeInputConfig: {
      automaticActivityDetection: {
        disabled: false,
        prefixPaddingMs: lc.prefixPaddingMs ?? 20,
        silenceDurationMs: lc.silenceDurationMs ?? 700,
      },
    },
  };

  // Thinking budget 0 = lowest latency on Gemini 2.5 Flash Live
  if (typeof lc.thinkingBudget === "number") {
    config.thinkingConfig = { thinkingBudget: lc.thinkingBudget };
  }

  // Unlimited-length sessions: compress context when it grows large
  if (compression.enabled !== false) {
    config.contextWindowCompression = {
      triggerTokens: compression.triggerTokens ?? 100000,
      slidingWindow: {
        targetTokens: compression.targetTokens ?? 8000,
      },
    };
  }

  // Session resumption: empty object starts tracking; handle resumes after disconnect
  if (lc.sessionResumption !== false) {
    config.sessionResumption = resumptionHandle
      ? { handle: resumptionHandle }
      : {};
  }

  // Tools (e.g. next_code_review) — only if interviewer defines any
  if (Array.isArray(interviewer.tools) && interviewer.tools.length) {
    config.tools = interviewer.tools;
  }

  return config;
};
