import { Schema, model } from "mongoose";
import { locationSchema } from "./Jobs.js";

const socialMediaLogo = {
  linkedin: {
    type: String,
    required: true,
  },
  x: {
    type: String,
    required: true,
  },
  instagram: {
    type: String,
    required: true,
  },
};

const companySchema = new Schema(
  {
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    name: {
      type: String,
      required: true,
    },
    slug: {
      type: String,
      required: true,
    },
    description: {
      type: String,
      required: true,
    },
    logo: {
      type: String,
      required: true,
    },
    socialMedia: {
      type: socialMediaLogo,
    },
    industry: {
      type: String,
      required: true,
    },
    size: {
      type: String,
      enum: ["1-10", "11-50", "51-200", "201-500", "500+"],
      default: "1-10",
    },
    location: locationSchema,
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true, versionKey: false },
);

const Company = model("Company", companySchema);
export default Company;
