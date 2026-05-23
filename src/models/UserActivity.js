import { Schema, model } from "mongoose";

const userActivitySchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    sessionId: { type: String, default: "" },
    eventType: {
      type: String,
      enum: ["page_view", "api_call", "milestone"],
      required: true,
    },
    path: { type: String, default: "" },
    method: { type: String, default: "" },
    statusCode: { type: Number, default: null },
    durationMs: { type: Number, default: null },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, versionKey: false },
);

userActivitySchema.index({ userId: 1, createdAt: -1 });
userActivitySchema.index({ createdAt: -1 });

const UserActivity = model("UserActivity", userActivitySchema);
export default UserActivity;
