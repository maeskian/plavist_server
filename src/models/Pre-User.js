// Temporary signup record before email verification; auto-expires after 2 minutes.
import { model, Schema } from "mongoose";

export const PREUSER_TTL_SECONDS = 120;

const PreUserSchema = new Schema({
  name: {
    type: String,
    required: true,
  },
  email: {
    type: String,
    required: true,
    lowercase: true,
    trim: true,
    validate: {
      validator: function (v) {
        return /^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*(\.\w{2,3})+$/.test(v);
      },
      message: (props) => `${props.value} is not a valid email address!`,
    },
  },
  password: {
    type: String,
    required: true,
    minlength: [8, "Password must be at least 8 characters long"],
    validate: {
      validator: function (v) {
        return /\d/.test(v);
      },
      message: (props) => `${props.value} must contain at least one number!`,
    },
  },
  role: {
    type: String,
    enum: ["candidate", "recruiter", "admin"],
    default: "candidate",
  },
  isEmailVerified: {
    type: Boolean,
    default: false,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

PreUserSchema.index({ email: 1, role: 1 }, { unique: true });
PreUserSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: PREUSER_TTL_SECONDS },
);

const PreUser = model("PreUser", PreUserSchema);
export default PreUser;
