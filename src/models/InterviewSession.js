import { Schema, model } from "mongoose";

const singleQuestionSchema = new Schema({
  questionId: { type: String, required: true }, // Better than index
  type: {
    type: String,
    enum: ["verbal", "code-review", "code-solving", "dsa"],
    required: true,
  },

  questionText: { type: String, required: true },
  problemStatement: String,
  language: String,

  initialCode: String,
  buggyCode: String,
  currentCandidateCode: String,

  testCases: [
    {
      input: String,
      expectedOutput: String,
      description: String,
    },
  ],

  status: {
    type: String,
    enum: ["pending", "active", "submitted", "evaluated"],
    default: "pending",
  },

  evaluation: {
    relevance: Number,
    depth: Number,
    clarity: Number,
    overall: Number,
  },
  startedAt: Date,
  completedAt: Date,
});

const InterviewSessionSchema = new Schema(
  {
    interviewId: {
      type: Schema.Types.ObjectId,
      ref: "Interview",
      required: true,
      unique: true, // ← Important
    },
    questions: [singleQuestionSchema],
    currentQuestionId: String,
    // Remove duplicated cachedContext — just reference or minimal fields
  },
  { timestamps: true },
);

const InterviewSession = model("InterviewSession", InterviewSessionSchema);
export default InterviewSession;
