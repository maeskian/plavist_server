// Interviewer personas for Gemini Live — system instructions + Live API config per round.
// Pipeline stages point at an interviewer by `key`; NewInterview loads it at session start.
import { Schema, model } from "mongoose";

const interviewerSchema = new Schema(
  {
    // Stable id used on pipeline stages (e.g. "tech_verbal")
    key: { type: String, required: true, unique: true, trim: true },

    name: { type: String, required: true }, // Recruiter-facing label
    description: { type: String, default: "" },

    // Which pipeline stage type this interviewer belongs to
    stageType: {
      type: String,
      required: true,
      enum: ["verbal_round", "code_review_round"],
    },

    // Job domain this interviewer is tuned for
    domain: {
      type: String,
      required: true,
      enum: ["coding", "design", "general"],
    },

    // Gemini Live model id
    model: {
      type: String,
      default: "gemini-live-2.5-flash-native-audio",
    },

    voiceName: { type: String, default: "Puck" },

    // Full system instruction template. Placeholders filled at runtime:
    // {{candidateName}} {{companyName}} {{jobTitle}} {{skills}} {{jobDescription}}
    // {{durationMinutes}} {{questionCountMin}} {{questionCountMax}}
    // {{reviewCount}} {{codeReviewsRemaining}}
    systemInstruction: { type: String, required: true },

    // Live API function declarations (empty for pure verbal rounds)
    tools: { type: Schema.Types.Mixed, default: [] },

    // Performance / session settings applied in ai.live.connect config
    liveConfig: {
      // Thinking off = lowest latency for voice interviews (Gemini 2.5)
      thinkingBudget: { type: Number, default: 0 },

      // Keep long sessions alive (docs: compression + resumption)
      contextWindowCompression: {
        enabled: { type: Boolean, default: true },
        triggerTokens: { type: Number, default: 100000 },
        targetTokens: { type: Number, default: 8000 },
      },
      sessionResumption: { type: Boolean, default: true },

      // VAD: 500–800ms silence is recommended (too low = cut-off mid-sentence)
      silenceDurationMs: { type: Number, default: 700 },
      prefixPaddingMs: { type: Number, default: 20 },
    },

    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false },
);

const Interviewer = model("Interviewer", interviewerSchema);
export default Interviewer;
