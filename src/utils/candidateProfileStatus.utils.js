import Candidate from "../models/Candidate.js";
import { calculateProfileScoreLogic } from "./candidateProfileUtils.js";
import { createGeneralInterviewForCandidate } from "../services/createGeneralInterview.service.js";

// Preparation windows after failing an interview.
// - General interview: 1 week
// - Skill-based interview: 3 weeks
const GENERAL_RETRY_DAYS = 7;
const SKILL_RETRY_DAYS = 21;

export const isProfileComplete = (candidate) => {
  const hasResume = Boolean(candidate.resume?.trim());
  const hasEducation =
    Array.isArray(candidate.education) && candidate.education.length > 0;
  const hasSkills =
    Array.isArray(candidate.skills) && candidate.skills.length > 0;
  const hasExperience =
    (Array.isArray(candidate.workExperience) &&
      candidate.workExperience.length > 0) ||
    Boolean(candidate.experienceLevel);

  return hasResume && hasEducation && hasSkills && hasExperience;
};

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
 * Gate-keeping: profile completion unlocks interviews but not the talent pool.
 */
export const syncProfileStatus = async (candidateId) => {
  const candidate = await Candidate.findById(candidateId);
  if (!candidate) return null;

  if (candidate.profileStatus === "TALENT_POOL_READY") {
    candidate.plavistScore = calculateProfileScoreLogic(candidate);
    await candidate.save();
    return candidate.profileStatus;
  }

  const wasIncomplete = candidate.profileStatus === "PROFILE_INCOMPLETE";

  if (isProfileComplete(candidate)) {
    if (candidate.profileStatus === "PROFILE_INCOMPLETE") {
      candidate.profileStatus = "PROFILE_COMPLETE";
    }
  } else {
    candidate.profileStatus = "PROFILE_INCOMPLETE";
  }

  candidate.plavistScore = calculateProfileScoreLogic(candidate);
  await candidate.save();

  // Gate-keeping: general interview unlocks only after profile is complete
  if (
    wasIncomplete &&
    candidate.profileStatus === "PROFILE_COMPLETE" &&
    candidate.generalInterview?.status === "not_started"
  ) {
    try {
      await createGeneralInterviewForCandidate(candidateId);
    } catch (e) {
      console.error("[ProfileStatus] general interview create:", e.message);
    }
  }

  return candidate.profileStatus;
};

export const markTalentPoolReady = async (candidateId) => {
  await Candidate.findByIdAndUpdate(candidateId, {
    $set: {
      profileStatus: "TALENT_POOL_READY",
      talentPoolEligible: true,
    },
  });
};

export { GENERAL_RETRY_DAYS, SKILL_RETRY_DAYS };
