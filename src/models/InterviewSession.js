// One document per pipeline stage run — reconnects independently per round.
import { Schema, model } from "mongoose";

const turnSchema = new Schema(
  {
    role: { type: String, enum: ["candidate", "ai"], required: true },
    text: { type: String, required: true },
  },
  { timestamps: true, _id: false },
);

const codeTaskSchema = new Schema(
  {
    title: { type: String, required: true },
    language: { type: String },
    code: { type: String },
    instructions: { type: String },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const interviewSessionSchema = new Schema(
  {
    interviewId: {
      type: Schema.Types.ObjectId,
      ref: "Interview",
      required: true,
    },
    stageOrder: { type: Number, required: true },
    stageType: { type: String, required: true },
    stageConfig: { type: Schema.Types.Mixed, default: {} },
    durationMinutes: { type: Number, required: true },

    status: {
      type: String,
      enum: ["pending", "in_progress", "completed", "cancelled"],
      default: "pending",
    },

    turns: [turnSchema],

    // code_review_round only
    codeReviewsRemaining: { type: Number, default: 0 },
    activeCodeTask: { type: codeTaskSchema, default: null },
    codeTasks: [codeTaskSchema],

    // dsa_round only
    dsaProblem: { type: Schema.Types.Mixed, default: null },
    dsaSubmissions: [
      {
        code: String,
        verdict: String,
        createdAt: { type: Date, default: Date.now },
      },
    ],

    // system_design_round only
    canvasSnapshots: [
      {
        imageUrl: String,
        note: String,
        createdAt: { type: Date, default: Date.now },
      },
    ],

    videoUrl: { type: String, default: null },

    aiAnalysis: {
      overallScore: { type: Number, min: 0, max: 100, default: null },
      communicationScore: { type: Number, min: 0, max: 100, default: null },
      technicalScore: { type: Number, min: 0, max: 100, default: null },
      summary: { type: String, default: "" },
      strengths: [{ point: String, evidence: String }],
      weaknesses: [{ point: String, evidence: String }],
      greenFlags: [{ point: String, evidence: String }],
      redFlags: [{ point: String, evidence: String }],
      followUpQuestions: [String],
      needsHumanReview: { type: Boolean, default: false },
      recommendation: {
        type: String,
        enum: ["strong_yes", "yes", "neutral", "no", "strong_no", null],
        default: null,
      },
      feedback: { type: String, default: "" },
      analyzedAt: { type: Date, default: null },
    },

    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

interviewSessionSchema.index(
  { interviewId: 1, stageOrder: 1 },
  { unique: true },
);

const InterviewSession = model("InterviewSession", interviewSessionSchema);
export default InterviewSession;
