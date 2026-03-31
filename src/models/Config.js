import { Schema, model } from "mongoose";

// Stores platform-wide configuration flags as key/value pairs.
// Keys used by this app:
//   waitlist_active     Boolean  – true = waitlist mode (auth blocked)
//   early_access_price  Number   – amount in paise (INR × 100) for Razorpay
//   cal_booking_url     String   – cal.com link shown after payment

const configSchema = new Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    value: {
      type: Schema.Types.Mixed,
      required: true,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true },
);

const Config = model("Config", configSchema);
export default Config;
