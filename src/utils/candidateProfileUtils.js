import Candidate from "../models/Candidate.js";
import { syncProfileStatus } from "./candidateProfileStatus.utils.js";

// Profile quality only — interview completion no longer affects the score
// (general/skill platform interviews were removed in Phase 1).
const SCORE_WEIGHTS = {
  base: 25,
  resume: 20,
  social: 10,
  workExperience: 15,
  education: 15,
  jobPreference: 15,
};

export const calculateProfileScoreLogic = (candidate) => {
  let score = SCORE_WEIGHTS.base;

  if (candidate.resume && candidate.resume.trim() !== "") {
    score += SCORE_WEIGHTS.resume;
  }

  if (
    Array.isArray(candidate.socialLinks) &&
    candidate.socialLinks.length > 0
  ) {
    score += SCORE_WEIGHTS.social;
  }

  if (
    Array.isArray(candidate.workExperience) &&
    candidate.workExperience.length > 0
  ) {
    score += SCORE_WEIGHTS.workExperience;
  }

  if (Array.isArray(candidate.education) && candidate.education.length > 0) {
    score += SCORE_WEIGHTS.education;
  }

  if (candidate.jobPreference) {
    score += SCORE_WEIGHTS.jobPreference;
  }

  return Math.min(100, Math.max(0, Math.round(score)));
};

export const recalculateAndSaveProfileScore = async (candidateId) => {
  try {
    const candidate = await Candidate.findById(candidateId);
    if (!candidate) return null;

    const newScore = calculateProfileScoreLogic(candidate);
    candidate.plavistScore = newScore;
    await candidate.save();
    await syncProfileStatus(candidateId);
    return newScore;
  } catch (error) {
    console.error("[ProfileScore] Recalculation failed:", error);
    return null;
  }
};
