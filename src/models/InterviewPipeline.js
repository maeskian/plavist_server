// One pipeline per job — an ordered list of interview stages, recruiter-editable.
import { Schema, model } from "mongoose";

const pipelineStageSchema = new Schema(
  {
    order: { type: Number, required: true },
    type: {
      type: String,
      required: true,
      enum: [
        "verbal_round",
        "code_review_round",
        // "dsa_round",
        // "system_design_round",
        // "design_round", // non-IT: portfolio/graphic design walkthrough
        // "behavioral_round",
        // "cultural_fit_round",
      ],
    },
    label: { type: String, required: true }, // recruiter-facing name, editable
    durationMinutes: { type: Number, required: true, max: 15 },
    // Which Interviewer persona runs this round (e.g. tech_verbal, code_review, hr_coding)
    // Not required in schema so older pipelines still load; publish/update backfills it.
    interviewerKey: { type: String, default: null },
    // Free-form, stage-specific config so new stage types never need a schema change:
    // verbal_round        -> { questionCountMin, questionCountMax }
    // code_review_round   -> { reviewCount }
    config: { type: Schema.Types.Mixed, default: {} },
  },
  { _id: true },
);

const interviewPipelineSchema = new Schema(
  {
    jobId: {
      type: Schema.Types.ObjectId,
      ref: "Jobs",
      required: true,
      unique: true,
    },
    companyId: { type: Schema.Types.ObjectId, ref: "Company", required: true },
    stages: { type: [pipelineStageSchema], default: [] },
    status: { type: String, enum: ["draft", "published"], default: "draft" },
    generatedBy: { type: String, enum: ["ai", "recruiter"], default: "ai" },
  },
  { timestamps: true, versionKey: false },
);

const InterviewPipeline = model("InterviewPipeline", interviewPipelineSchema);
export default InterviewPipeline;
