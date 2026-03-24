import { Schema, model } from "mongoose";

const aiSettingsSchema = new Schema(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    // ── Interview AI Settings ──────────────────────────────────────────
    interview: {
      maxQuestions: {
        type: Number,
        default: 5,
        min: 1,
        max: 20,
      },
      timeLimitMinutes: {
        type: Number,
        default: 30,
        min: 5,
        max: 120,
      },
      difficulty: {
        type: String,
        enum: ["easy", "medium", "hard", "mixed"],
        default: "mixed",
      },
      behaviour: {
        type: String,
        default: "professional and encouraging",
      },
      customPrompt: {
        type: String,
        default: "",
      },
      followUpEnabled: {
        type: Boolean,
        default: true,
      },
      maxFollowUps: {
        type: Number,
        default: 1,
        min: 0,
        max: 3,
      },
    },

    // ── Resume Analyser AI Settings ────────────────────────────────────
    resumeAnalyser: {
      strictness: {
        type: String,
        enum: ["lenient", "moderate", "strict"],
        default: "moderate",
      },
      minimumMatchScore: {
        type: Number,
        default: 40,
        min: 0,
        max: 100,
      },
      customPrompt: {
        type: String,
        default: "",
      },
    },

    // ── Final Analyser AI Settings ─────────────────────────────────────
    finalAnalyser: {
      autoReject: {
        type: Boolean,
        default: true,
      },
      autoRejectThreshold: {
        type: Number,
        default: 30,
        min: 0,
        max: 100,
      },
      autoShortlistThreshold: {
        type: Number,
        default: 70,
        min: 0,
        max: 100,
      },
      customPrompt: {
        type: String,
        default: "",
      },
    },
  },
  { timestamps: true, versionKey: false },
);

// One settings document per company
aiSettingsSchema.index({ companyId: 1 }, { unique: true });

const AiSettings = model("AiSettings", aiSettingsSchema);
export default AiSettings;
