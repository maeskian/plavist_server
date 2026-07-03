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
        enum: [
          "question",
          "answer",
          "feedback",
          "followup",
          "code-solve",
          "code-review",
          "code_discussion",
          "submission",
          "evaluation",
        ],
      },

      problemType: {
        type: String,
        enum: ["verbal", "code-solving", "code-review"],
      },

      metadata: {
        questionId: String,
        codeSnippet: String, // Current code when this message was sent
        isFinalSubmission: Boolean,
        testResults: Array, // For submissions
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
