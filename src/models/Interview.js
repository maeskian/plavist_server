import { Schema, model } from "mongoose";
import crypto from "crypto";

const interviewSchema = new Schema(
  {
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: "Application",
      required: true,
    },
    jobId: {
      type: Schema.Types.ObjectId,
      ref: "Jobs",
      required: true,
    },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
    },
    candidateId: {
      type: Schema.Types.ObjectId,
      ref: "Candidate",
    },
    candidateName: { type: String, required: true },
    candidateEmail: { type: String, required: true },
    candidatePhone: { type: String, required: true },

    token: {
      type: String,
      required: true,
      unique: true,
      default: () => crypto.randomBytes(32).toString("hex"),
    },
    questions: [
      {
        question: { type: String, required: true },
        difficulty: {
          type: String,
          enum: ["easy", "medium", "hard"],
        },
      },
    ],
    answers: [
      {
        questionIndex: { type: Number, required: true },
        question: { type: String, required: true },
        answer: { type: String, default: "" },
        answeredAt: { type: Date, default: Date.now },
      },
    ],
    feedbackPerQuestion: [
      {
        questionIndex: { type: Number, required: true },
        feedback: { type: String, default: "" },
      },
    ],
    currentQuestionIndex: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ["pending", "in_progress", "completed", "analyzed"],
      default: "pending",
    },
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
