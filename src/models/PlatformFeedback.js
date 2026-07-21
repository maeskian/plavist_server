// User and candidate feedback submitted after interviews or generally.
import { Schema, model } from "mongoose";

const platformFeedbackSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    candidateId: {
      type: Schema.Types.ObjectId,
      ref: "Candidate",
      default: null,
    },
    interviewId: {
      type: Schema.Types.ObjectId,
      ref: "Interview",
      default: null,
    },
    context: {
      type: String,
      enum: ["post_interview", "general"],
      default: "post_interview",
    },
    rating: { type: Number, min: 1, max: 5, default: null },
    message: { type: String, required: true, trim: true },
    candidateEmail: { type: String, default: "" },
    interviewType: { type: String, default: "" },
  },
  { timestamps: true, versionKey: false },
);

platformFeedbackSchema.index({ createdAt: -1 });
platformFeedbackSchema.index({ interviewId: 1 });

const PlatformFeedback = model("PlatformFeedback", platformFeedbackSchema);
export default PlatformFeedback;
