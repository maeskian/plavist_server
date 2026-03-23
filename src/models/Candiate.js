import { Schema, model } from "mongoose";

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
  CompanyName: String,
  Role: String,
  StartDate: Date,
  EndDate: Date,
  Description: String,
  isCurrent: {
    type: Boolean,
    default: false,
  },
});

const EducationSchema = new Schema({
  Degree: String,
  Institution: String,
  GraduationYear: Number,
  Description: String,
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
    preferredWorkType: {
      type: String,
      enum: ["full-time", "part-time", "contract", "freelance"],
      required: true,
    },
    resume: {
      type: String,
      default: "",
    },
    workExperince: [WorkExperienceSchema],
    education: [EducationSchema],
    socialLinks: [SocialLinkSchema],
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true, versionKey: false },
);

const Candidate = model("Candidate", candidateSchema);
export default Candidate;
