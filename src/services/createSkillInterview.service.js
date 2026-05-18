import Interview from "../models/Interview.js";
import Candidate from "../models/Candidate.js";
import User from "../models/User.js";
import {
  isRetryCooldownActive,
} from "../utils/candidateProfileStatus.utils.js";

export const createSkillInterviewForCandidate = async (candidateId) => {
  const candidate = await Candidate.findById(candidateId).populate("userId");
  if (!candidate) throw new Error("Candidate not found");

  if (candidate.generalInterview?.status !== "passed") {
    throw new Error("General interview must be passed before skill interview");
  }

  const lastSkill =
    candidate.skillInterviews?.[candidate.skillInterviews.length - 1];

  if (
    lastSkill?.status === "failed" &&
    isRetryCooldownActive(lastSkill.retryAvailableAt)
  ) {
    // Paid ₹119 retry consumes one credit and skips the 7-day wait
    if ((candidate.skillRetryCredits || 0) > 0) {
      candidate.skillRetryCredits -= 1;
      if (lastSkill.retryAvailableAt) {
        lastSkill.retryAvailableAt = null;
      }
      await candidate.save();
    } else {
      throw new Error(
        "Skill interview retry available after 7-day cooldown, or pay ₹119 for an instant retry.",
      );
    }
  }

  const existing = await Interview.findOne({
    candidateId,
    interviewType: "skill_based",
    status: { $in: ["pending", "in_progress"] },
  });

  if (existing) {
    return {
      alreadyExists: true,
      token: existing.token,
      interviewUrl: `${process.env.FRONTEND_URL || "http://localhost:3000"}/interview/${existing.token}`,
    };
  }

  const user = candidate.userId;
  const skills = candidate.skills?.length ? candidate.skills : ["general"];

  const interview = await Interview.create({
    candidateId,
    candidateName: user?.name || "Candidate",
    candidateEmail: candidate.contactEmail,
    candidatePhone: candidate.contactPhone,
    interviewType: "skill_based",
    status: "pending",
    timeLimitMinutes: 25,
    metadata: { skillsCovered: skills },
  });

  const interviewUrl = `${process.env.FRONTEND_URL || "http://localhost:3000"}/interview/${interview.token}`;

  return {
    success: true,
    token: interview.token,
    interviewId: interview._id,
    interviewUrl,
  };
};
