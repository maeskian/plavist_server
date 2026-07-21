// Company subscription plan, billing cycle, and monthly usage quotas.
import { Schema, model } from "mongoose";

const companySubscriptionSchema = new Schema(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      unique: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    planId: {
      type: String,
      enum: [
        "starter",
        "recruiter_growth",
        "recruiter_pro",
        "premium",
        "growth",
        "scale",
      ],
      default: "starter",
    },
    status: {
      type: String,
      enum: [
        "active",
        "trialing",
        "expired",
        "cancelled",
        "pending",
        "past_due",
        "paused",
      ],
      default: "active",
    },
    trialEndsAt: { type: Date, default: null },
    nextBillingAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    currentPeriodStart: { type: Date, default: Date.now },
    currentPeriodEnd: { type: Date, default: null },
    razorpaySubscriptionId: { type: String, default: null },
    razorpayCustomerId: { type: String, default: null },
    cancelAtPeriodEnd: { type: Boolean, default: false },
    usage: {
      applicationsThisMonth: { type: Number, default: 0 },
      resumeAnalysesThisMonth: { type: Number, default: 0 },
      aiInterviewsScheduledThisMonth: { type: Number, default: 0 },
      usageMonthKey: { type: String, default: "" },
    },
    lastPayment: {
      razorpayOrderId: String,
      razorpayPaymentId: String,
      razorpaySubscriptionId: String,
      amountPaise: Number,
      paidAt: Date,
    },
  },
  { timestamps: true, versionKey: false },
);

companySubscriptionSchema.index({ userId: 1 });
companySubscriptionSchema.index({ status: 1, currentPeriodEnd: 1 });
companySubscriptionSchema.index({ razorpaySubscriptionId: 1 });

const CompanySubscription = model(
  "CompanySubscription",
  companySubscriptionSchema,
);
export default CompanySubscription;
