import { Schema, model } from "mongoose";

export const ROUND_TYPES = {
  VERBAL: "verbal",
  CODE_REVIEW: "code_review",
  DS_ALGO: "ds_algo",
  DESIGN_VERBAL: "design_verbal",
  DESIGN_PRACTICAL: "design_practical",
};

export const ROUND_STATUS = {
  PENDING: "pending",
  ACTIVE: "active",
  SUBMITTED: "submitted",
  EVALUATED: "evaluated",
};

const turnSchema = new Schema(
  {
    role: { type: String, enum: ["candidate", "ai"], required: true },
    text: { type: String, required: true },
    isFollowUp: { type: Boolean, default: false },
    evaluation: {
      relevance: { type: Number },
      depth: { type: Number },
      clarity: { type: Number },
      overall: { type: Number },
    },
  },
  { timestamps: true, _id: false },
);

const testCaseSchema = new Schema(
  {
    input: { type: String, required: true },
    expectedOutput: { type: String, required: true },
    description: { type: String, required: true },
  },
  { _id: false },
);

const hiddenTestCaseSchema = new Schema(
  {
    input: { type: String, required: true },
    expectedOutput: { type: String, required: true },
  },
  { _id: false },
);

const roundSchema = new Schema({
  type: { type: String, enum: Object.values(ROUND_TYPES), required: true },
  status: {
    type: String,
    enum: Object.values(ROUND_STATUS),
    default: ROUND_STATUS.PENDING,
  },

  questionText: { type: String, required: true },

  maxFollowUps: { type: Number, default: 0 },
  followUpsUsed: { type: Number, default: 0 },

  code: { type: String },
  language: { type: String },

  constraints: { type: String },
  testCases: [testCaseSchema],
  hiddenTestCases: [hiddenTestCaseSchema],

  penpotFileUrl: { type: String },
  designBrief: { type: String },

  turns: [turnSchema],

  evaluation: { type: String },

  startedAt: { type: Date },
  completedAt: { type: Date },
});

const interviewSessionSchema = new Schema(
  {
    interviewId: {
      type: Schema.Types.ObjectId,
      ref: "Interview",
      required: true,
      unique: true,
    },

    rounds: [roundSchema],

    currentRoundIndex: { type: Number, default: 0 },
  },
  { timestamps: true },
);

const InterviewSession = model("InterviewSession", interviewSessionSchema);

export default InterviewSession;
