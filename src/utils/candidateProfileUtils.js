import Candidate from "../models/Candidate.js";
import { syncProfileStatus } from "./candidateProfileStatus.utils.js";

const SCORE_WEIGHTS = {
  base: 25,
  resume: 15,
  social: 5,
  workExperience: 10,
  education: 10,
  jobPreference: 10, // NEW
  generalInterview: 15,
  skillInterview: 10,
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

  // Job Preference set?
  if (candidate.jobPreference) {
    score += SCORE_WEIGHTS.jobPreference;
  }

  // General interview done?
  const hasGeneral =
    candidate.hasTakenGeneralInterview === true ||
    (Array.isArray(candidate.completedInterviews) &&
      candidate.completedInterviews.some((i) => i.interviewType === "general"));

  if (hasGeneral) {
    score += SCORE_WEIGHTS.generalInterview;
  }

  // Skill interview done?
  const hasSkill =
    (Array.isArray(candidate.completedInterviews) &&
      candidate.completedInterviews.some(
        (i) =>
          i.interviewType === "skill" || i.interviewType === "skill_based",
      )) ||
    (Array.isArray(candidate.skillInterviews) &&
      candidate.skillInterviews.some((s) => s.status === "passed"));

  if (hasSkill) {
    score += SCORE_WEIGHTS.skillInterview;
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
