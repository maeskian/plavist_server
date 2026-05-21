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
      enum: ["starter", "premium", "growth", "scale"],
      default: "starter",
    },
    status: {
      type: String,
      enum: ["active", "expired", "cancelled", "pending"],
      default: "active",
    },
    currentPeriodStart: { type: Date, default: Date.now },
    currentPeriodEnd: { type: Date, default: null },
    razorpaySubscriptionId: { type: String, default: null },
    razorpayCustomerId: { type: String, default: null },
    cancelAtPeriodEnd: { type: Boolean, default: false },
    usage: {
      applicationsThisMonth: { type: Number, default: 0 },
      usageMonthKey: { type: String, default: "" },
    },
    lastPayment: {
      razorpayOrderId: String,
      razorpayPaymentId: String,
      amountPaise: Number,
      paidAt: Date,
    },
  },
  { timestamps: true, versionKey: false },
);

// companyId index comes from unique: true on the field — do not add schema.index({ companyId })
companySubscriptionSchema.index({ userId: 1 });
companySubscriptionSchema.index({ status: 1, currentPeriodEnd: 1 });

const CompanySubscription = model(
  "CompanySubscription",
  companySubscriptionSchema,
);
export default CompanySubscription;
