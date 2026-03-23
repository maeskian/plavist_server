import { Schema, model } from "mongoose";

const questionSchema = new Schema(
  {
    jobId: {
      type: Schema.Types.ObjectId,
      ref: "Jobs",
      required: true,
    },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    questions: {
      type: [
        {
          question: { type: String, required: true },
          difficulty: {
            type: String,
            enum: ["easy", "medium", "hard"],
          },
        },
      ],
      validate: {
        validator: function (arr) {
          return arr.length >= 5 && arr.length <= 20;
        },
        message: "Questionnaire must have between 5 and 20 questions",
      },
    },
    difficulty: {
      type: String,
      enum: ["easy", "medium", "hard", "mixed"],
      default: "mixed",
    },
    experienceLevel: {
      type: String,
      enum: ["entry", "mid", "associate", "senior"],
      required: true,
    },
    // imageUrl: {
    //   type: String,
    // },
  },
  { timestamps: true, versionKey: false },
);

const Question = model("Question", questionSchema);
export default Question;
