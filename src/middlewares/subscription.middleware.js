// Recruiter subscription gates for job slots, AI interviews, and application views.
import Company from "../models/Company.js";
import { sendErrorRes } from "../utils/sendResponse.utils.js";
import {
  assertCanPublishJob,
  assertCanViewApplication,
  assertCanScheduleInterview,
} from "../services/subscription.service.js";

const getCompanyForAdmin = async (userId) => {
  return Company.findOne({ createdBy: userId });
};

export const requireActiveJobSlot = async (req, res, next) => {
  try {
    if (req.user?.role !== "admin") return next();

    const company = await getCompanyForAdmin(req.user.id);
    if (!company) {
      return sendErrorRes(
        res,
        400,
        null,
        "Create your company profile before posting jobs.",
      );
    }

    const check = await assertCanPublishJob(company._id, req.user.id);
    if (!check.allowed) {
      return sendErrorRes(res, 403, { code: check.code, ...check }, check.message);
    }

    req.company = company;
    req.subscriptionCheck = check;
    next();
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to verify subscription");
  }
};

export const requireAiJobInterviews = async (req, res, next) => {
  try {
    if (req.user?.role !== "admin") return next();

    const company = await getCompanyForAdmin(req.user.id);
    if (!company) {
      return sendErrorRes(res, 400, null, "Company not found");
    }

    const check = await assertCanScheduleInterview(company._id);
    if (!check.allowed) {
      return sendErrorRes(
        res,
        403,
        {
          code: check.code,
          requiredPlan: check.requiredPlan || "recruiter_growth",
          ...check,
        },
        check.message ||
          "AI interview limit reached. Upgrade your plan to shortlist more candidates.",
      );
    }

    req.company = company;
    next();
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to verify plan features");
  }
};

export const trackApplicationView = async (req, res, next) => {
  try {
    if (req.user?.role !== "admin") return next();

    const company = await getCompanyForAdmin(req.user.id);
    if (!company) return next();

    const check = await assertCanViewApplication(company._id, req.user.id);
    if (!check.allowed) {
      return sendErrorRes(res, 403, { code: check.code }, check.message);
    }

    req.company = company;
    next();
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to verify application quota");
  }
};
