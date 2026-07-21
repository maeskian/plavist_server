// Razorpay payment records for subscriptions and candidate unlocks.
import { Schema, model } from "mongoose";

const paymentSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    candidateId: {
      type: Schema.Types.ObjectId,
      ref: "Candidate",
    },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
    },
    type: {
      type: String,
      enum: [
        "skill_interview_retry",
        "general_interview_retry",
        "general_analysis_unlock",
        "skill_analysis_unlock",
        "job_analysis_unlock",
        "subscription_upgrade",
        "subscription_renewal",
      ],
      required: true,
    },
    planId: { type: String, default: null },
    amountPaise: { type: Number, required: true },
    currency: { type: String, default: "INR" },
    status: {
      type: String,
      enum: ["created", "paid", "failed", "refunded"],
      default: "created",
    },
    razorpayOrderId: { type: String, required: true },
    razorpayPaymentId: { type: String, default: null },
    razorpaySignature: { type: String, default: null },
    metadata: { type: Schema.Types.Mixed, default: {} },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

paymentSchema.index({ razorpayOrderId: 1 });
paymentSchema.index({ userId: 1, type: 1, status: 1 });

const Payment = model("Payment", paymentSchema);
export default Payment;
