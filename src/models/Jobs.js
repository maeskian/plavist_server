// Job posting owned by a company, including requirements and application stats.
import { Schema, model } from "mongoose";
import { locationSchema } from "./utils/Location.js";

const jobsSchema = new Schema(
  {
    title: {
      type: String,
      required: true,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    description: {
      type: String,
      required: true,
    },
    mode: {
      type: String,
      enum: ["remote", "hybrid", "onsite"],
    },
    workType: {
      type: String,
      enum: ["full-time", "part-time", "contract", "freelance"],
      required: true,
    },
    type: {
      type: String,
      enum: [
        "coding",
        "design",
        "marketing",
        "sales",
        "hr",
        "finance",
        "legal",
        "other",
      ],
      required: true,
    },
    jobType: {
      type: String,
      enum: ["Indian", "World Wide"],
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
    applicationDeadline: {
      type: Date,
      required: false,
    },
    status: {
      type: String,
      enum: ["draft", "published", "paused", "closed"],
      required: true,
    },
    skills: {
      type: [String],
      required: true,
    },
    location: locationSchema,
    salary: {
      type: Number,
      default: null,
    },
    currency: {
      type: String,
      enum: ["INR", "USD", "EUR", "GBP"],
      default: "INR",
    },
    disclosed: {
      type: Boolean,
      default: true,
    },
    equity: {
      type: Number,
      default: 0,
    },
    totalApplicants: {
      type: Number,
      default: 0,
    },
    views: {
      type: Number,
      default: 0,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true, versionKey: false },
);

const Jobs = model("Jobs", jobsSchema);
export default Jobs;
