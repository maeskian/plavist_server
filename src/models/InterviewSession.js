import { Schema, model } from "mongoose";

// What: one spoken turn in the live interview.
// Why: flat log so scoring/resume don't depend on rigid round slots.
const turnSchema = new Schema(
  {
    role: { type: String, enum: ["candidate", "ai"], required: true },
    text: { type: String, required: true },
    evaluation: {
      relevance: { type: Number },
      depth: { type: Number },
      clarity: { type: Number },
      overall: { type: Number },
    },
  },
  { timestamps: true, _id: false },
);

// What: a code-review exercise shown to the candidate.
const codeTaskSchema = new Schema(
  {
    title: { type: String, required: true },
    language: { type: String },
    code: { type: String },
    instructions: { type: String },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const interviewSessionSchema = new Schema(
  {
    interviewId: {
      type: Schema.Types.ObjectId,
      ref: "Interview",
      required: true,
      unique: true,
    },

    // Full conversation — source of truth for resume + analysis
    turns: [turnSchema],

    // How many code-review exercises the model may still start
    codeReviewsRemaining: { type: Number, default: 0 },

    // Task currently on the candidate's screen (restored on refresh)
    activeCodeTask: { type: codeTaskSchema, default: null },

    // All code tasks started this session (audit / analysis)
    codeTasks: [codeTaskSchema],

    // What: one soft "wrap up" cue already sent. Why: avoid spamming time warnings.
    wrapUpSent: { type: Boolean, default: false },
  },
  { timestamps: true },
);

const InterviewSession = model("InterviewSession", interviewSessionSchema);

export default InterviewSession;
