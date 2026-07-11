/**
 * India-market pricing (INR). Amounts in paise for Razorpay (×100).
 * Free | Growth (₹2999, 14-day trial) | Pro (₹6999)
 */
export const RECRUITER_TRIAL_DAYS =
  Number(process.env.RECRUITER_TRIAL_DAYS) || 14;

export const RECRUITER_PLANS = {
  starter: {
    id: "starter",
    name: "Free",
    description: "Try Plavist with limited AI hiring",
    priceInr: 0,
    pricePaise: 0,
    billingPeriodDays: 30,
    trialDays: 0,
    limits: {
      activeJobs: 1,
      resumeAnalysesPerMonth: 30,
      aiInterviewsPerMonth: 2,
      applicationsPerMonth: 10000,
      aiJobInterviews: true,
      talentPoolJobAlerts: false,
      aiJobCreation: true,
    },
    features: [
      "1 active job posting",
      "30 AI resume analyses / month",
      "2 AI interviews / month",
      "AI job creation",
    ],
  },
  recruiter_growth: {
    id: "recruiter_growth",
    name: "Growth",
    description: "For growing teams hiring across multiple roles",
    priceInr: 2999,
    pricePaise: 299900,
    billingPeriodDays: 30,
    billingInterval: "monthly",
    trialDays: RECRUITER_TRIAL_DAYS,
    limits: {
      activeJobs: 3,
      resumeAnalysesPerMonth: 300,
      aiInterviewsPerMonth: 20,
      applicationsPerMonth: 10000,
      aiJobInterviews: true,
      talentPoolJobAlerts: true,
      aiJobCreation: true,
    },
    trialLimits: {
      activeJobs: 1,
      resumeAnalysesPerMonth: 50,
      aiInterviewsPerMonth: 3,
    },
    features: [
      "3 active job postings",
      "300 AI resume analyses / month",
      "20 AI interviews / month",
      "AI resume scoring & shortlist",
      "Job-specific AI interviews",
      "Talent pool email alerts",
      "AI job creation",
    ],
  },
  recruiter_pro: {
    id: "recruiter_pro",
    name: "Pro",
    description: "High-volume hiring with expanded AI limits",
    priceInr: 6999,
    pricePaise: 699900,
    billingPeriodDays: 30,
    billingInterval: "monthly",
    trialDays: 0,
    limits: {
      activeJobs: 10,
      resumeAnalysesPerMonth: 1000,
      aiInterviewsPerMonth: 50,
      applicationsPerMonth: 10000,
      aiJobInterviews: true,
      talentPoolJobAlerts: true,
      aiJobCreation: true,
    },
    features: [
      "10 active job postings",
      "1,000 AI resume analyses / month",
      "50 AI interviews / month",
      "Everything in Growth",
      "Priority support",
    ],
  },
};

export const LEGACY_PLAN_ID_MAP = {
  premium: "recruiter_pro",
  growth: "recruiter_growth",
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

export const PAID_RECRUITER_PLAN_IDS = ["recruiter_growth", "recruiter_pro"];

/** During Growth trial, use trialLimits instead of full plan limits. */
export const getEffectiveLimits = (sub, plan) => {
  const base = plan?.limits || RECRUITER_PLANS.starter.limits;
  if (sub?.status === "trialing" && plan?.trialLimits) {
    return { ...base, ...plan.trialLimits };
  }
  return base;
};

export const getRazorpayPlanIdForGrowth = () =>
  process.env.RAZORPAY_PLAN_RECRUITER_GROWTH ||
  process.env.RAZORPAY_PLAN_RECRUITER_PRO ||
  "";

export const getRazorpayPlanIdForRecruiter = getRazorpayPlanIdForGrowth;
