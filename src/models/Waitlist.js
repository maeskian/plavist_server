import { Schema, model } from "mongoose";

const waitlistSchema = new Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      trim: true,
      lowercase: true,
    },
    phone: {
      type: String,
      trim: true,
      default: "",
    },
    status: {
      type: String,
      enum: ["pending", "paid", "approved", "rejected"],
      default: "pending",
    },
    paymentStatus: {
      type: String,
      enum: ["unpaid", "initiated", "paid", "failed"],
      default: "unpaid",
    },
    razorpayOrderId: {
      type: String,
      default: null,
    },
    razorpayPaymentId: {
      type: String,
      default: null,
    },
    razorpaySignature: {
      type: String,
      default: null,
    },
    amountPaid: {
      type: Number,
      default: 0,
    },
    earlyAccessGrantedAt: {
      type: Date,
      default: null,
    },
    adminNotes: {
      type: String,
      default: "",
    },
    source: {
      type: String,
      default: "",
    },
  },
  { timestamps: true },
);

const Waitlist = model("Waitlist", waitlistSchema);
export default Waitlist;
