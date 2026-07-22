// Candidate application to a job, including resume and AI analysis results.
import { Schema, model } from "mongoose";

const applicationSchema = new Schema(
  {
    candidateId: {
      type: Schema.Types.ObjectId,
      ref: "Candidate",
    },
    applicantName: {
      type: String,
      required: true,
    },
    applicantEmail: {
      type: String,
      required: true,
    },
    applicantPhoneNumber: {
      type: String,
      required: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
    jobId: {
      type: Schema.Types.ObjectId,
      ref: "Jobs",
      required: true,
    },
    type: {
      type: String,
      enum: ["coding", "design"],
      default: "coding",
    },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
    },
    resume: {
      type: String,
      required: true,
    },
    coverLetter: {
      type: String,
      default: "",
    },
    status: {
      type: String,
      enum: [
        "pending",
        "shortlisted",
        "ai_interview_scheduled",
        "ai_interview_complete",
        "ai_shortlisted",
        "ai_rejected",
        "interview_scheduled",
        "interview_complete",
        "pending_human_review",
        "accepted",
        "rejected",
      ],
      default: "pending",
    },
    rejectedAt: { type: Date, default: null },
    extractedSkills: [{ type: String }],
    experienceLevel: {
      type: String,
      enum: [
        "internship",
        "entry-level",
        "associate",
        "mid-level",
        "senior-level",
      ],
    },
    extractedExperience: {
      type: String,
      default: null,
    },
    analysisResume: {
      type: String,
      enum: ["pending", "completed", "failed", "quota_exceeded"],
    },
    aiResumeToJobAnalysis: {
      aiScore: {
        type: Number,
        default: 0,
      },
      jobRelevanceScore: {
        type: Number,
        min: 0,
        max: 100,
      },
      jobMatchScore: {
        type: Number,
        min: 0,
        max: 100,
      },
    },
    aiFinalInterviewAnalysis: {
      matchScore: Number,
      summary: String,
      strengths: [{ point: String, evidence: String }],
      weaknesses: [{ point: String, evidence: String }],
      greenFlags: [{ point: String, evidence: String }],
      redFlags: [{ point: String, evidence: String }],
      analyzedAt: Date,
      aiRejectionReason: {
        type: String,
        default: null,
      },
      recommendation: {
        type: String,
        enum: ["strong_yes", "yes", "neutral", "no", "strong_no", null],
        default: null,
      },
    },
  },
  { timestamps: true, versionKey: false },
);

const Application = model("Application", applicationSchema);
export default Application;
