// Recomputes profile completion percent, status, and plavist score for a candidate.
import Candidate from "../models/Candidate.js";
import { calculateProfileScoreLogic } from "./candidateProfileUtils.js";
import {
  calculateProfileCompletionPercent,
  PROFILE_READY_PERCENT,
} from "./profileCompletion.utils.js";

export const syncProfileStatus = async (candidateId) => {
  const candidate = await Candidate.findById(candidateId);
  if (!candidate) return null;

  const percent = calculateProfileCompletionPercent(candidate);
  candidate.profileCompletionPercent = percent;
  candidate.profileStatus =
    percent >= PROFILE_READY_PERCENT ? "PROFILE_READY" : "PROFILE_INCOMPLETE";
  candidate.plavistScore = calculateProfileScoreLogic(candidate);
  await candidate.save();

  return candidate.profileStatus;
};
