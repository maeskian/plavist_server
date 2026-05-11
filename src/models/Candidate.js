// src/models/Candidate.js  (note the correct spelling)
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
  description: String,
});

const ExperienceYearsSchema = new Schema({
  // renamed for clarity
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
      required: true,
    },
    experienceYears: { type: ExperienceYearsSchema, default: () => ({}) },

    resume: { type: String, default: "" }, // store URL/path
    workExperience: [WorkExperienceSchema], // FIXED TYPO
    education: [EducationSchema],
    socialLinks: [SocialLinkSchema],

    plavistScore: { type: Number, default: 30, min: 0, max: 100 }, // keep both for now or remove one

    completedInterviews: [
      {
        interviewId: { type: Schema.Types.ObjectId, ref: "Interview" },
        interviewType: {
          type: String,
          enum: ["general", "skill", "practise-skill", "job_specific"],
        },
        score: { type: Number, default: 0 },
        completedAt: { type: Date, default: Date.now },
      },
    ],

    jobPreference: { type: Schema.Types.ObjectId, ref: "JobPreference" },
    applications: [{ type: Schema.Types.ObjectId, ref: "Application" }],

    isActive: { type: Boolean, default: true },
    hasTakenGeneralInterview: { type: Boolean, default: false }, // FIXED

    generalInterview: {
      interviewId: { type: Schema.Types.ObjectId, ref: "Interview" },
      status: {
        type: String,
        enum: ["not_started", "passed", "failed"],
        default: "not_started",
      },
      score: { type: Number, default: null },
      completedAt: { type: Date, default: null },
    },
    skillInterviews: [
      {
        interviewId: { type: Schema.Types.ObjectId, ref: "Interview" },
        skillsCovered: [String],
        status: { type: String, enum: ["passed", "failed"] },
        overallScore: Number,
        completedAt: Date,
      },
    ],
    talentPoolEligible: { type: Boolean, default: false },
  },
  { timestamps: true, versionKey: false },
);

// Optional but powerful: instance method so you can do candidate.calculateScore()
candidateSchema.methods.calculateProfileScore = function () {
  // implementation below
  return calculateProfileScoreLogic(this);
};

candidateSchema.index({ talentPoolEligible: 1, "generalInterview.status": 1 });

const Candidate = model("Candidate", candidateSchema);
export default Candidate;
