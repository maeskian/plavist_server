import { Schema, model } from "mongoose";

export const locationSchema = new Schema({
  address: {
    type: String,
  },
  city: {
    type: String,
  },
  state: {
    type: String,
  },
  zip: {
    type: String,
  },
});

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
      required: true,
    },
    status: {
      type: String,
      enum: ["draft", "published", "paused", "closed"],
      required: true,
    },
    skills: {
      type: [String],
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
      required: true,
    },
    location: locationSchema,
    salary: {
      type: Number,
      required: true,
    },
    disclosed: {
      type: Boolean,
      required: true,
    },
    equity: {
      type: Number,
      required: true,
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
