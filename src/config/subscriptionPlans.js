/**
 * India-market pricing (INR). Amounts in paise for Razorpay (×100).
 * Starter is free; recruiter_pro is the single paid recurring plan.
 */
export const RECRUITER_TRIAL_DAYS =
  Number(process.env.RECRUITER_TRIAL_DAYS) || 14;

export const RECRUITER_PLANS = {
  starter: {
    id: "starter",
    name: "Free",
    description: "Get started with up to 2 active job postings",
    priceInr: 0,
    pricePaise: 0,
    billingPeriodDays: 30,
    trialDays: 0,
    limits: {
      activeJobs: 2,
      applicationsPerMonth: 10000,
      aiJobInterviews: false,
      talentPoolJobAlerts: false,
      aiJobCreation: true,
    },
    features: [
      "Up to 2 active job postings",
      "Unlimited application views",
      "Candidate talent pool browsing",
      "AI job creation",
    ],
  },
  recruiter_pro: {
    id: "recruiter_pro",
    name: "Plavist Pro",
    description: "Unlimited hiring with full AI recruitment suite",
    priceInr: 2499,
    pricePaise: 249900,
    billingPeriodDays: 30,
    billingInterval: "monthly",
    trialDays: RECRUITER_TRIAL_DAYS,
    limits: {
      activeJobs: 999,
      applicationsPerMonth: 10000,
      aiJobInterviews: true,
      talentPoolJobAlerts: true,
      aiJobCreation: true,
    },
    features: [
      "Unlimited active job postings",
      "Unlimited application views",
      "AI resume scoring & shortlist",
      "Job-specific AI interviews",
      "Talent pool email alerts on publish",
      "AI job creation",
      "Priority support",
    ],
  },
};

/** Legacy plan ids map to recruiter_pro for existing DB rows */
export const LEGACY_PLAN_ID_MAP = {
  premium: "recruiter_pro",
  growth: "recruiter_pro",
  scale: "recruiter_pro",
};

export const normalizePlanId = (planId) =>
  LEGACY_PLAN_ID_MAP[planId] || planId || "starter";

export const CANDIDATE_PAYMENTS = {
  skillInterviewRetry: {
    id: "skill_interview_retry",
    label: "Skill interview retry",
    priceInr: 0,
    pricePaise: 0,
    description:
      "Skill interview retry is free after the 3-week preparation window.",
  },
  generalInterviewRetry: {
    id: "general_interview_retry",
    label: "General interview retry",
    priceInr: 0,
    pricePaise: 0,
    description:
      "General interview retry is free after the 1-week preparation window.",
  },
  generalAnalysisUnlock: {
    id: "general_analysis_unlock",
    label: "General interview mentor analysis",
    priceInr: 0,
    pricePaise: 0,
    description: "Free personalized mentor report for general interviews",
  },
  skillAnalysisUnlock: {
    id: "skill_analysis_unlock",
    label: "Skill interview mentor analysis",
    priceInr: 10,
    pricePaise: 1000,
    description:
      "Unlock your full AI mentor report with skill-specific improvement plan",
  },
  jobAnalysisUnlock: {
    id: "job_analysis_unlock",
    label: "Job interview mentor analysis",
    priceInr: 15,
    pricePaise: 1500,
    description:
      "Unlock your full AI mentor report with job-specific coaching and resources",
  },
};

export const getRecruiterPlan = (planId) => {
  const normalized = normalizePlanId(planId);
  return RECRUITER_PLANS[normalized] || RECRUITER_PLANS.starter;
};

export const PAID_RECRUITER_PLAN_IDS = ["recruiter_pro"];

export const getRazorpayPlanIdForRecruiter = () =>
  process.env.RAZORPAY_PLAN_RECRUITER_PRO || "";
