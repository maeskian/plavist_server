import { Schema, model } from "mongoose";

const DEFAULT_INTERVIEW_SETTINGS = {
  maxQuestions: 20,
  verbalQuestionCount: 10,
  codeReviewCount: 4,
  timeLimitMinutes: 30,
  difficulty: "mixed",
  behaviour: "professional and encouraging",
  customPrompt: "",
  followUpEnabled: true,
  maxFollowUps: 3,
};

const DEFAULT_RESUME_ANALYSER_SETTINGS = {
  strictness: "moderate",
  minimumMatchScore: 60,
  customPrompt: "",
};

const DEFAULT_FINAL_ANALYSER_SETTINGS = {
  autoReject: true,
  autoRejectThreshold: 30,
  autoShortlistThreshold: 70,
  customPrompt: "",
};

const DEFAULT_AI_SETTINGS = {
  interview: DEFAULT_INTERVIEW_SETTINGS,
  resumeAnalyser: DEFAULT_RESUME_ANALYSER_SETTINGS,
  finalAnalyser: DEFAULT_FINAL_ANALYSER_SETTINGS,
};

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
        default: DEFAULT_INTERVIEW_SETTINGS.maxQuestions,
        min: 1,
        max: 20,
      },
      verbalQuestionCount: {
        type: Number,
        default: DEFAULT_INTERVIEW_SETTINGS.verbalQuestionCount,
        min: 1,
        max: 20,
      },
      codeReviewCount: {
        type: Number,
        default: DEFAULT_INTERVIEW_SETTINGS.codeReviewCount,
        min: 0,
        max: 3,
      },
      timeLimitMinutes: {
        type: Number,
        default: DEFAULT_INTERVIEW_SETTINGS.timeLimitMinutes,
        min: 5,
        max: 120,
      },
      difficulty: {
        type: String,
        enum: ["easy", "medium", "hard", "mixed"],
        default: DEFAULT_INTERVIEW_SETTINGS.difficulty,
      },
      behaviour: {
        type: String,
        default: DEFAULT_INTERVIEW_SETTINGS.behaviour,
      },
      customPrompt: {
        type: String,
        default: DEFAULT_INTERVIEW_SETTINGS.customPrompt,
      },
      followUpEnabled: {
        type: Boolean,
        default: DEFAULT_INTERVIEW_SETTINGS.followUpEnabled,
      },
      maxFollowUps: {
        type: Number,
        default: DEFAULT_INTERVIEW_SETTINGS.maxFollowUps,
        min: 0,
        max: 3,
      },
    },

    // ── Resume Analyser AI Settings ────────────────────────────────────
    resumeAnalyser: {
      strictness: {
        type: String,
        enum: ["lenient", "moderate", "strict"],
        default: DEFAULT_RESUME_ANALYSER_SETTINGS.strictness,
      },
      minimumMatchScore: {
        type: Number,
        default: DEFAULT_RESUME_ANALYSER_SETTINGS.minimumMatchScore,
        min: 0,
        max: 100,
      },
      customPrompt: {
        type: String,
        default: DEFAULT_RESUME_ANALYSER_SETTINGS.customPrompt,
      },
    },

    // ── Final Analyser AI Settings ─────────────────────────────────────
    finalAnalyser: {
      autoReject: {
        type: Boolean,
        default: DEFAULT_FINAL_ANALYSER_SETTINGS.autoReject,
      },
      autoRejectThreshold: {
        type: Number,
        default: DEFAULT_FINAL_ANALYSER_SETTINGS.autoRejectThreshold,
        min: 0,
        max: 100,
      },
      autoShortlistThreshold: {
        type: Number,
        default: DEFAULT_FINAL_ANALYSER_SETTINGS.autoShortlistThreshold,
        min: 0,
        max: 100,
      },
      customPrompt: {
        type: String,
        default: DEFAULT_FINAL_ANALYSER_SETTINGS.customPrompt,
      },
    },
  },
  { timestamps: true, versionKey: false },
);

// One settings document per company
aiSettingsSchema.index({ companyId: 1 }, { unique: true });

const AiSettings = model("AiSettings", aiSettingsSchema);

export {
  DEFAULT_AI_SETTINGS,
  DEFAULT_INTERVIEW_SETTINGS,
  DEFAULT_RESUME_ANALYSER_SETTINGS,
  DEFAULT_FINAL_ANALYSER_SETTINGS,
};
export default AiSettings;
