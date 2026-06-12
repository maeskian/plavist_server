import Candidate from "../models/Candidate.js";
import { sendErrorRes } from "../utils/sendResponse.utils.js";
import { isRetryCooldownActive } from "../utils/candidateProfileStatus.utils.js";

export const requireTalentPoolReady = async (req, res, next) => {
  try {
    if (!req.user || req.user.role !== "candidate") {
      return next();
    }

    const candidate = await Candidate.findOne({ userId: req.user.id }).select(
      "profileStatus talentPoolEligible",
    );

    if (!candidate) {
      return sendErrorRes(res, 403, null, "Candidate profile not found");
    }

    // Gate-keeping: only talent-pool candidates may browse jobs or apply
    if (
      candidate.profileStatus !== "TALENT_POOL_READY" &&
      !candidate.talentPoolEligible
    ) {
      return sendErrorRes(
        res,
        403,
        null,
        "Complete your onboarding interviews to access jobs. You must reach talent pool status first.",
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
        "Complete your profile (resume, education, skills, experience) before starting interviews.",
      );
    }

    req.candidate = candidate;
    next();
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to verify profile");
  }
};

export const requireGeneralPassed = async (req, res, next) => {
  try {
    const candidate = await Candidate.findOne({ userId: req.user.id });
    if (!candidate) {
      return sendErrorRes(res, 403, null, "Candidate profile not found");
    }

    if (candidate.generalInterview?.status !== "passed") {
      if (
        candidate.generalInterview?.status === "failed" &&
        isRetryCooldownActive(candidate.generalInterview?.retryAvailableAt)
      ) {
        return sendErrorRes(
          res,
          403,
          null,
          "General interview retry is available after the 1-week preparation window.",
        );
      }
      return sendErrorRes(
        res,
        403,
        null,
        "Pass the general interview before starting the skill interview.",
      );
    }

    req.candidate = candidate;
    next();
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to verify general interview");
  }
};
