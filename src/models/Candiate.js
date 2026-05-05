import { Schema, model } from "mongoose";
import JobPreference from "./JobPreference.js";
/**
 * This will have all the below details
 * fullname, username, email, phone number, work experience, social links, certificates, Educationn, profileScore, isVerified
 */
const SocialLinkSchema = new Schema({
  platform: {
    type: String,
    enum: ["linkedin", "github", "twitter", "personal_website"],
    required: true,
  },
  url: {
    type: String,
    required: true,
  },
});

const WorkExperienceSchema = new Schema({
  companyName: String,
  role: String,
  startDate: Date,
  endDate: Date,
  description: String,
  isCurrent: {
    type: Boolean,
    default: false,
  },
});

const EducationSchema = new Schema({
  degree: String,
  institution: String,
  graduationYear: Number,
  description: String,
});

const ExperienceYears = new Schema({
  years: Number,
  months: Number,
  isFresher: {
    type: Boolean,
    default: false,
  },
});

const candidateSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    contactPhone: {
      type: String,
      default: "",
    },
    contactEmail: {
      type: String,
      default: "",
    },
    applications: [
      {
        type: Schema.Types.ObjectId,
        ref: "Application",
      },
    ],
    skills: {
      type: [String],
      required: true,
    },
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
    experienceYears: ExperienceYears,
    resume: {
      type: String,
      default: "",
    },
    workExperince: [WorkExperienceSchema],
    education: [EducationSchema],
    socialLinks: [SocialLinkSchema],
    profileScore: {
      type: Number,
      default: 0,
    },
    jobPreference: {
      type: Schema.Types.ObjectId,
      ref: "JobPreference",
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true, versionKey: false },
);

const Candidate = model("Candidate", candidateSchema);
export default Candidate;
