export const GENERAL_PASS_SCORE = 60;
export const SKILL_PASS_TECH_SCORE = 65;
export const JOB_PASS_SCORE = 70;
export const JOB_PASS_RESUME_MATCH = 70;

/** Mentor analysis is free for all interview types. Application report stays free. */
export const MENTOR_UNLOCK_PRICES_INR = {
  general: 0,
  skill_based: 0,
  job_specific: 0,
};

const ANALYSIS_UNLOCK_BY_TYPE = {
  general: {
    paymentType: "general_analysis_unlock",
    pricingKey: "generalAnalysisUnlock",
  },
  skill_based: {
    paymentType: "skill_analysis_unlock",
    pricingKey: "skillAnalysisUnlock",
  },
  job_specific: {
    paymentType: "job_analysis_unlock",
    pricingKey: "jobAnalysisUnlock",
  },
};

/** Razorpay payment metadata for mentor analysis unlock by interview type. */
export function getAnalysisUnlockMeta(interviewType) {
  const key =
    interviewType === "skill_based"
      ? "skill_based"
      : interviewType === "general"
        ? "general"
        : "job_specific"; // coding | verbal | job_specific
  return {
    ...ANALYSIS_UNLOCK_BY_TYPE[key],
    priceInr: MENTOR_UNLOCK_PRICES_INR[key],
  };
}
