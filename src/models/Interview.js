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
    interviewVideoUrl: { type: String, default: null },
    scheduledAt: { type: Date, default: null },
    interviewNotes: { type: String, default: "" },
    metadata: { type: Schema.Types.Mixed, default: {} },
    timeLimitMinutes: { type: Number, default: 45 },
    questionsAsked: { type: Number, default: 0 },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },

    //For the Recruiter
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

    //For Candidate
    candidateMentorAnalysis: {
      status: {
        type: String,
        enum: ["pending", "processing", "ready", "skipped", "failed"],
        default: null,
      },
      generatedAt: { type: Date, default: null },
      unlockPriceInr: { type: Number, default: null },
      requiresPayment: { type: Boolean, default: false },
      isUnlocked: { type: Boolean, default: false },
      unlockedAt: { type: Date, default: null },
      paymentId: {
        type: Schema.Types.ObjectId,
        ref: "Payment",
        default: null,
      },
      hideOutcome: { type: Boolean, default: false },
      preview: {
        executiveSummary: { type: String, default: "" },
        highlights: [String],
      },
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
          {
            title: String,
            detail: String,
            exampleFromInterview: String,
          },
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
        actionPlan: [
          {
            priority: String,
            task: String,
            timeframe: String,
          },
        ],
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

    // ─────────────────────────────────────────────────────────────────────────
    // FIXED: Placed at the ROOT level of the schema where it belongs
    // ─────────────────────────────────────────────────────────────────────────
    cachedContext: {
      candidateContext: {
        skills: { type: [String], default: [] },
        experienceLevel: { type: String, default: null },
        workExperience: { type: Array, default: [] },
        education: { type: Array, default: [] },
      },
      interviewSettings: { type: Object, default: null },
    },
  },
  { timestamps: true, versionKey: false },
);

const Interview = model("Interview", interviewSchema);
export default Interview;
