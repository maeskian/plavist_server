import Interview from "../models/Interview.js";
import Candidate from "../models/Candidate.js";
import { sendGeneralInterviewInviteEmail } from "./mail.service.js";
import { isRetryCooldownActive } from "../utils/candidateProfileStatus.utils.js";

const frontendUrl = () =>
  process.env.FRONTEND_URL || "http://localhost:3000";

/**
 * First-time general interview when profile becomes complete.
 */
export const createGeneralInterviewForCandidate = async (candidateId) => {
  try {
    const candidate = await Candidate.findById(candidateId).populate("userId");
    if (!candidate) throw new Error("Candidate not found");

    const user = candidate.userId;
    if (!user) throw new Error("User not found for candidate");

    const existing = await Interview.findOne({
      candidateId,
      interviewType: "general",
      status: { $in: ["pending", "in_progress"] },
    });

    if (existing) {
      return {
        alreadyExists: true,
        token: existing.token,
        interviewUrl: `${frontendUrl()}/interview/${existing.token}`,
      };
    }

    const interview = await Interview.create({
      candidateId,
      candidateName: user.name,
      candidateEmail: candidate.contactEmail,
      candidatePhone: candidate.contactPhone,
      interviewType: "general",
      status: "pending",
      timeLimitMinutes: 20,
    });

    candidate.generalInterview = {
      interviewId: interview._id,
      status: "not_started",
    };
    candidate.hasTakenGeneralInterview = false;
    await candidate.save();

    const interviewUrl = `${frontendUrl()}/interview/${interview.token}`;

    try {
      await sendGeneralInterviewInviteEmail({
        to: candidate.contactEmail,
        candidateName: user.name,
        interviewUrl,
      });
    } catch (emailErr) {
      console.error(
        "[GeneralInterview] Email failed (non-critical):",
        emailErr.message,
      );
    }

    return {
      success: true,
      token: interview.token,
      interviewId: interview._id,
      interviewUrl,
    };
  } catch (error) {
    console.error("[createGeneralInterviewForCandidate] Error:", error);
    throw error;
  }
};

/**
 * Start or retry general interview (free after cooldown, or paid ₹99 credit).
 */
export const restartGeneralInterviewForCandidate = async (candidateId) => {
  const candidate = await Candidate.findById(candidateId).populate("userId");
  if (!candidate) throw new Error("Candidate not found");

  const user = candidate.userId;
  const gi = candidate.generalInterview;

  // Already passed — no retry
  if (gi?.status === "passed") {
    throw new Error("General interview already passed");
  }

  // Reuse active session
  const active = await Interview.findOne({
    candidateId,
    interviewType: "general",
    status: { $in: ["pending", "in_progress"] },
  });

  if (active) {
    return {
      alreadyExists: true,
      token: active.token,
      interviewUrl: `${frontendUrl()}/interview/${active.token}`,
    };
  }

  const isRetry = gi?.status === "failed";
  let usedPaidCredit = false;

  if (isRetry && isRetryCooldownActive(gi?.retryAvailableAt)) {
    if ((candidate.generalRetryCredits || 0) > 0) {
      candidate.generalRetryCredits -= 1;
      usedPaidCredit = true;
      if (gi.retryAvailableAt) {
        gi.retryAvailableAt = null;
      }
      await candidate.save();
    } else {
      throw new Error(
        "General interview retry is available after the 3-day cooldown, or pay ₹99 for an instant retry.",
      );
    }
  }

  const interview = await Interview.create({
    candidateId,
    candidateName: user?.name || "Candidate",
    candidateEmail: candidate.contactEmail,
    candidatePhone: candidate.contactPhone,
    interviewType: "general",
    status: "pending",
    timeLimitMinutes: 20,
    isPaidRetry: usedPaidCredit,
  });

  candidate.generalInterview = {
    interviewId: interview._id,
    status: "not_started",
    score: null,
    completedAt: null,
    retryAvailableAt: null,
  };
  candidate.hasTakenGeneralInterview = false;
  await candidate.save();

  const interviewUrl = `${frontendUrl()}/interview/${interview.token}`;

  return {
    success: true,
    token: interview.token,
    interviewId: interview._id,
    interviewUrl,
    isRetry,
  };
};
