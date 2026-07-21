// Scheduled AI interview for a job application, including analysis results.
import { model, Schema } from "mongoose";
import crypto from "crypto";

const interviewSchema = new Schema(
  {
    applicationId: { type: Schema.Types.ObjectId, ref: "Application" },
    jobId: { type: Schema.Types.ObjectId, ref: "Jobs" },
    companyId: { type: Schema.Types.ObjectId, ref: "Company" },
    candidateId: { type: Schema.Types.ObjectId, ref: "Candidate" },
    pipelineId: {
      type: Schema.Types.ObjectId,
      ref: "InterviewPipeline",
      required: true,
    },

    candidateName: { type: String, required: true },
    candidateEmail: { type: String, required: true },
    candidatePhone: { type: String, required: true },

    // Frozen copy of pipeline.stages at invite time — editing the pipeline
    // template later never changes an interview already sent to a candidate.
    stagesSnapshot: { type: Schema.Types.Mixed, required: true },
    currentStageIndex: { type: Number, default: 0 },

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

    interviewVideoUrl: { type: String, default: null }, // one recording, whole pipeline
    scheduledAt: { type: Date, default: null },
    interviewNotes: { type: String, default: "" },
    metadata: { type: Schema.Types.Mixed, default: {} },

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
      feedback: { type: String, default: "" },
      analyzedAt: { type: Date, default: null },
    },

    candidateMentorAnalysis: {
      status: {
        type: String,
        enum: ["pending", "processing", "ready", "skipped", "failed"],
        default: null,
      },
      generatedAt: { type: Date, default: null },
      report: {
        mentorLetter: { type: String, default: "" },
        overallScore: { type: Number, min: 0, max: 100, default: null },
        scoreBreakdown: {
          communication: { type: Number, default: null },
          technical: { type: Number, default: null },
          confidence: { type: Number, default: null },
          structure: { type: Number, default: null },
        },
        whatWentWell: [
          { title: String, detail: String, exampleFromInterview: String },
        ],
        areasToImprove: [
          {
            title: String,
            detail: String,
            exampleFromInterview: String,
            impact: String,
          },
        ],
        questionByQuestion: [
          {
            question: String,
            yourAnswer: String,
            feedback: String,
            score: Number,
          },
        ],
        actionPlan: [{ priority: String, task: String, timeframe: String }],
        learningResources: [
          {
            title: String,
            url: String,
            type: { type: String, default: "article" },
            whyRecommended: String,
            isFree: { type: Boolean, default: true },
          },
        ],
        practicePrompts: [String],
        interviewTips: [String],
      },
    },
  },
  { timestamps: true, versionKey: false },
);

const Interview = model("Interview", interviewSchema);

export default Interview;
