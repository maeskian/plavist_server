import Candidate from "../models/Candidate.js";
import { sendErrorRes } from "../utils/sendResponse.utils.js";
import { PROFILE_READY_PERCENT } from "../utils/profileCompletion.utils.js";

/**
 * Gate for job browse/apply: candidate profile must be >= 90% complete.
 * Non-candidates (recruiters, public) pass through untouched.
 */
export const requireProfileReady = async (req, res, next) => {
  try {
    if (!req.user || req.user.role !== "candidate") {
      return next();
    }

    const candidate = await Candidate.findOne({ userId: req.user.id }).select(
      "profileStatus profileCompletionPercent",
    );

    if (!candidate) {
      return sendErrorRes(res, 403, null, "Candidate profile not found");
    }

    const percent = candidate.profileCompletionPercent ?? 0;
    const ready =
      candidate.profileStatus === "PROFILE_READY" ||
      percent >= PROFILE_READY_PERCENT;

    if (!ready) {
      return sendErrorRes(
        res,
        403,
        null,
        `Complete your profile to at least ${PROFILE_READY_PERCENT}% to access jobs. Current: ${percent}%.`,
      );
    }

    req.candidate = candidate;
    next();
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to verify candidate access");
  }
};

export const requireProfileComplete = async (req, res, next) => {
  try {
    const candidate = await Candidate.findOne({ userId: req.user.id });
    if (!candidate) {
      return sendErrorRes(res, 403, null, "Candidate profile not found");
    }

    if (candidate.profileStatus === "PROFILE_INCOMPLETE") {
      return sendErrorRes(
        res,
        403,
        null,
        "Complete your profile (resume, education, skills, experience) before continuing.",
      );
    }

    req.candidate = candidate;
    next();
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to verify profile");
  }
};
