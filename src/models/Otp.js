import { Schema, model } from "mongoose";

const otpSchema = new Schema(
  {
    email: { type: String, required: true },
    otp: { type: String, required: true },
    expiresAt: {
      type: Date,
      required: true,
      expires: 0, // Tells MongoDB to delete when this exact date hits
    },
  },
  { timestamps: true },
);

const Otp = model("Otp", otpSchema);
export default Otp;
