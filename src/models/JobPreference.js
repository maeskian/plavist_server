// Candidate job search preferences linked to their profile.
import { Schema, model } from "mongoose";

const JobPreferenceSchema = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  candidateId: {
    type: Schema.Types.ObjectId,
    ref: "Candidate",
    required: true,
  },
  experiencePreference: [
    {
      type: String,
      enum: [
        "internship",
        "entry-level",
        "associate",
        "mid-level",
        "senior-level",
      ],
    },
  ],
  workTypePreference: [
    {
      type: String,
      enum: ["full-time", "part-time", "contract", "freelance"],
    },
  ],
  companySizePreference: [
    {
      type: String,
      enum: ["1-10", "11-50", "51-200", "201-500", "500+"],
      default: "1-10",
    },
  ],
  industryPreference: [
    {
      type: String,
    },
  ],
  locationPreference: [
    {
      country: String,
      city: String,
    },
  ],
});

const JobPreference = model("JobPreference", JobPreferenceSchema);
export default JobPreference;
