import Candidate from "../models/Candidate.js";
import { calculateProfileScoreLogic } from "./candidateProfileUtils.js";
import {
  calculateProfileCompletionPercent,
  PROFILE_READY_PERCENT,
} from "./profileCompletion.utils.js";

// Preparation windows after failing an interview (legacy general/skill flows).
const GENERAL_RETRY_DAYS = 7;
const SKILL_RETRY_DAYS = 21;

export const addDays = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
};

export const isRetryCooldownActive = (retryAvailableAt) => {
  if (!retryAvailableAt) return false;
  return new Date(retryAvailableAt) > new Date();
};

/**
 * Recompute profileCompletionPercent, profileStatus and plavistScore.
 * PROFILE_READY (>= 90% completion) unlocks job browse + apply — no
 * general/skill interview gates anymore.
 */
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

export { GENERAL_RETRY_DAYS, SKILL_RETRY_DAYS };
