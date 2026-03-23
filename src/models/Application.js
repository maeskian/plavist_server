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
        "accepted",
        "rejected",
      ],
      default: "pending",
    },
    extractedSkills: [
      {
        type: String,
        enum: [
          "javascript",
          "react",
          "nodejs",
          "mongodb",
          "express",
          "typescript",
          "python",
          "django",
          "flask",
          "java",
          "spring boot",
          "c++",
          "html",
          "css",
          "tailwind",
          "aws",
          "docker",
          "kubernetes",
          "git",
          "github",
          "sql",
          "postgresql",
          "firebase",
          "nextjs",
          "redux",
          "graphql",
          "rest api",
          "linux",
          "figma",
          "testing",
        ],
      },
    ],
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
      enum: ["pending", "completed", "failed"],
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
      strengths: [String],
      weaknesses: [String],
      greenFlags: [String],
      redFlags: [String],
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
