// Candidate profile, work history, interview history, and application links.
import { Schema, model } from "mongoose";

const SocialLinkSchema = new Schema({
  platform: {
    type: String,
    enum: ["linkedin", "github", "twitter", "personal_website"],
    required: true,
  },
  url: { type: String, required: true },
});

const WorkExperienceSchema = new Schema({
  companyName: String,
  role: String,
  startDate: Date,
  endDate: Date,
  description: String,
  isCurrent: { type: Boolean, default: false },
});

const EducationSchema = new Schema({
  degree: String,
  institution: String,
  graduationYear: Number,
  gradeType: {
    type: String,
    enum: ["cgpa", "percentage"],
  },
  gradeValue: { type: Number, default: null },
  description: String,
});

const ExperienceYearsSchema = new Schema({
  years: { type: Number, default: 0 },
  months: { type: Number, default: 0 },
  isFresher: { type: Boolean, default: false },
});

const candidateSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    contactPhone: { type: String, default: "" },
    contactEmail: { type: String, default: "" },

    profileStatus: {
      type: String,
      enum: ["PROFILE_INCOMPLETE", "PROFILE_READY"],
      default: "PROFILE_INCOMPLETE",
    },

    profileCompletionPercent: { type: Number, default: 0, min: 0, max: 100 },

    skills: { type: [String], default: [] },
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
    experienceYears: { type: ExperienceYearsSchema, default: () => ({}) },

    resume: { type: String, default: "" },
    workExperience: [WorkExperienceSchema],
    education: [EducationSchema],
    socialLinks: [SocialLinkSchema],

    plavistScore: { type: Number, default: 30, min: 0, max: 100 },

    completedInterviews: [
      {
        interviewId: { type: Schema.Types.ObjectId, ref: "Interview" },
        interviewType: {
          type: String,
          enum: ["general", "skill", "skill_based", "job_specific"],
        },
        score: { type: Number, default: 0 },
        completedAt: { type: Date, default: Date.now },
      },
    ],

    jobPreference: { type: Schema.Types.ObjectId, ref: "JobPreference" },
    applications: [{ type: Schema.Types.ObjectId, ref: "Application" }],

    isActive: { type: Boolean, default: true },

    hasTakenGeneralInterview: { type: Boolean, default: false },

    generalInterview: {
      interviewId: { type: Schema.Types.ObjectId, ref: "Interview" },
      status: {
        type: String,
        enum: ["not_started", "passed", "failed"],
        default: "not_started",
      },
      score: { type: Number, default: null },
      completedAt: { type: Date, default: null },
      retryAvailableAt: { type: Date, default: null },
    },
    skillInterviews: [
      {
        interviewId: { type: Schema.Types.ObjectId, ref: "Interview" },
        skillsCovered: [String],
        status: { type: String, enum: ["passed", "failed"] },
        overallScore: Number,
        completedAt: Date,
        retryAvailableAt: Date,
      },
    ],
    talentPoolEligible: { type: Boolean, default: false },

    skillRetryCredits: { type: Number, default: 0 },
    generalRetryCredits: { type: Number, default: 0 },
  },
  { timestamps: true, versionKey: false },
);

candidateSchema.index({ profileStatus: 1, skills: 1 });
candidateSchema.index({ talentPoolEligible: 1, "generalInterview.status": 1 });

const Candidate = model("Candidate", candidateSchema);
export default Candidate;
