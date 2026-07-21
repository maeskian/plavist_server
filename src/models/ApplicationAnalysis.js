// Detailed AI resume trust analysis scores for a single job application.
import { Schema, model } from "mongoose";

const scoreDetailSchema = new Schema(
  {
    score: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    justification: {
      type: String,
      required: true,
    },
  },
  { _id: false },
);

const applicationAnalysisSchema = new Schema(
  {
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: "Application",
      required: true,
      unique: true,
    },
    impactScore: {
      type: scoreDetailSchema,
      required: true,
    },
    progressionScore: {
      type: scoreDetailSchema,
      required: true,
    },
    skillDepthScore: {
      type: scoreDetailSchema,
      required: true,
    },
    environmentFitScore: {
      type: scoreDetailSchema,
      required: true,
    },
    credibilityScore: {
      type: scoreDetailSchema,
      required: true,
    },
    overallTrustScore: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    executiveSummary: {
      type: String,
      required: true,
    },
  },
  { timestamps: true, versionKey: false },
);

const ApplicationAnalysis = model(
  "ApplicationAnalysis",
  applicationAnalysisSchema,
);
export default ApplicationAnalysis;
