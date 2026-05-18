import { Schema, model } from "mongoose";
import crypto from "crypto";

const interviewSchema = new Schema(
  {
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: "Application",
    },
    jobId: {
      type: Schema.Types.ObjectId,
      ref: "Jobs",
    },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
    },
    candidateId: {
      type: Schema.Types.ObjectId,
      ref: "Candidate",
    },
    candidateName: { type: String, required: true },
    candidateEmail: { type: String, required: true },
    candidatePhone: { type: String, required: true },
    interviewType: {
      type: String,
      enum: ["general", "skill_based", "job_specific"],
      default: "job_specific",
    },
    isPaidRetry: {
      type: Boolean,
      default: false,
    },
    token: {
      type: String,
      required: true,
      unique: true,
      default: () => crypto.randomBytes(32).toString("hex"),
    },
    status: {
      type: String,
      enum: ["pending", "in_progress", "completed", "analyzed"],
      default: "pending",
    },
    scheduledAt: { type: Date, default: null },
    interviewNotes: { type: String, default: "" },
    metadata: { type: Schema.Types.Mixed, default: {} },
    timeLimitMinutes: { type: Number, default: 30 },
    questionsAsked: { type: Number, default: 0 },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    aiAnalysis: {
      overallScore: { type: Number, min: 0, max: 100, default: null },
      communicationScore: { type: Number, min: 0, max: 100, default: null },
      technicalScore: { type: Number, min: 0, max: 100, default: null },
      summary: { type: String, default: "" },
      strengths: [String],
      weaknesses: [String],
      greenFlags: [String],
      redFlags: [String],
      recommendation: {
        type: String,
        enum: ["strong_yes", "yes", "neutral", "no", "strong_no", null],
        default: null,
      },
      analyzedAt: { type: Date, default: null },
    },
  },
  { timestamps: true, versionKey: false },
);

const Interview = model("Interview", interviewSchema);
export default Interview;
