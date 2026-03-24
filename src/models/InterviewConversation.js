import { Schema, model } from "mongoose";

const InterviewConversationSchema = new Schema({
  interviewId: {
    type: String,
    required: true,
    unique: true,
  },

  messages: [
    {
      role: {
        type: String,
        enum: ["ai", "candidate"],
        required: true,
      },

      content: {
        type: String,
        required: true,
      },

      type: {
        type: String,
        enum: ["question", "answer", "feedback", "followup"],
      },

      evaluation: {
        relevance: Number,
        depth: Number,
        clarity: Number,
        overall: Number,
      },

      decision: {
        action: {
          type: String,
          enum: ["next_question", "followup", "retry"],
        },
        reasoning: String,
      },

      timestamp: {
        type: Date,
        default: Date.now,
      },
    },
  ],
});

const InterviewConversation = model(
  "InterviewConversation",
  InterviewConversationSchema,
);

export default InterviewConversation;
