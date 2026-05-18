/**
 * India-market pricing (INR). Amounts in paise for Razorpay (×100).
 * Starter is free; paid plans unlock hiring volume + AI features.
 */
export const RECRUITER_PLANS = {
  starter: {
    id: "starter",
    name: "Starter",
    description: "Try Plavist with one active role",
    priceInr: 0,
    pricePaise: 0,
    billingPeriodDays: 30,
    limits: {
      activeJobs: 1,
      applicationsPerMonth: 20,
      aiJobInterviews: false,
      talentPoolJobAlerts: false,
      aiJobCreation: true,
    },
    features: [
      "1 active job posting",
      "Up to 20 applications / month",
      "Candidate talent pool browsing",
      "Basic application list",
    ],
  },
  growth: {
    id: "growth",
    name: "Growth",
    description: "For growing teams hiring regularly",
    priceInr: 1999,
    pricePaise: 199900,
    billingPeriodDays: 30,
    limits: {
      activeJobs: 5,
      applicationsPerMonth: 200,
      aiJobInterviews: true,
      talentPoolJobAlerts: true,
      aiJobCreation: true,
    },
    features: [
      "5 active job postings",
      "200 applications / month",
      "AI resume scoring & shortlist",
      "Job-specific AI interviews",
      "Talent pool email alerts on publish",
    ],
  },
  scale: {
    id: "scale",
    name: "Scale",
    description: "High-volume hiring without limits",
    priceInr: 4999,
    pricePaise: 499900,
    billingPeriodDays: 30,
    limits: {
      activeJobs: 50,
      applicationsPerMonth: 2000,
      aiJobInterviews: true,
      talentPoolJobAlerts: true,
      aiJobCreation: true,
    },
    features: [
      "50 active job postings",
      "2,000 applications / month",
      "All AI hiring features",
      "Priority talent pool matching",
    ],
  },
};

export const CANDIDATE_PAYMENTS = {
  skillInterviewRetry: {
    id: "skill_interview_retry",
    label: "Skill interview retry",
    priceInr: 119,
    pricePaise: 11900,
    description:
      "Instant retry for your skill interview without waiting 7 days",
  },
  generalInterviewRetry: {
    id: "general_interview_retry",
    label: "General interview retry",
    priceInr: 99,
    pricePaise: 9900,
    description:
      "Instant retry for your general interview without waiting 3 days",
  },
};

export const getRecruiterPlan = (planId) =>
  RECRUITER_PLANS[planId] || RECRUITER_PLANS.starter;

export const PAID_RECRUITER_PLAN_IDS = ["growth", "scale"];
