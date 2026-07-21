// Canonical skill names used across jobs and candidate profiles.
import { Schema, model } from "mongoose";

const skillSchema = new Schema({
  name: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  },
});

const Skill = model("Skill", skillSchema);
export default Skill;
