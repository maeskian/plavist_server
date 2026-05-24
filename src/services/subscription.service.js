import Company from "../models/Company.js";
import CompanySubscription from "../models/CompanySubscription.js";
import Jobs from "../models/Jobs.js";
import {
  getRecruiterPlan,
  RECRUITER_PLANS,
  normalizePlanId,
  RECRUITER_TRIAL_DAYS,
} from "../config/subscriptionPlans.js";

const monthKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

const addDays = (days, from = new Date()) => {
  const end = new Date(from);
  end.setDate(end.getDate() + days);
  return end;
};

export const ensureCompanySubscription = async (companyId, userId) => {
  let sub = await CompanySubscription.findOne({ companyId });
  if (sub) return sub;

  const plan = getRecruiterPlan("starter");
  sub = await CompanySubscription.create({
    companyId,
    userId,
    planId: "starter",
    status: "active",
    currentPeriodStart: new Date(),
    currentPeriodEnd: addDays(plan.billingPeriodDays),
    usage: {
      applicationsThisMonth: 0,
      usageMonthKey: monthKey(),
    },
  });
  return sub;
};

export const getSubscriptionForUser = async (userId) => {
  const company = await Company.findOne({ createdBy: userId });
  if (!company) return null;

  const sub = await ensureCompanySubscription(company._id, userId);
  const planId = normalizePlanId(sub.planId);
  if (sub.planId !== planId) {
    sub.planId = planId;
    await sub.save();
  }
  return { company, subscription: sub, plan: getRecruiterPlan(planId) };
};

const resetUsageIfNewMonth = async (sub) => {
  const key = monthKey();
  if (sub.usage?.usageMonthKey === key) return sub;

  sub.usage = {
    applicationsThisMonth: 0,
    usageMonthKey: key,
  };
  await sub.save();
  return sub;
};

export const isSubscriptionActive = (sub) => {
  if (!sub) return false;
  if (sub.planId === "starter") return true;
  if (sub.status === "trialing") {
    if (!sub.trialEndsAt) return true;
    return new Date(sub.trialEndsAt) > new Date();
  }
  if (sub.status !== "active") return false;
  if (!sub.currentPeriodEnd) return true;
  return new Date(sub.currentPeriodEnd) > new Date();
};

export const hasPaidRecruiterAccess = (sub) => {
  if (!sub) return false;
  const planId = normalizePlanId(sub.planId);
  if (planId !== "recruiter_pro") return false;
  return isSubscriptionActive(sub);
};

export const activateTrialSubscription = async ({
  companyId,
  userId,
  razorpaySubscriptionId,
  razorpayCustomerId,
}) => {
  const now = new Date();
  const trialEndsAt = addDays(RECRUITER_TRIAL_DAYS, now);
  const plan = getRecruiterPlan("recruiter_pro");

  const sub = await CompanySubscription.findOneAndUpdate(
    { companyId },
    {
      $set: {
        userId,
        planId: "recruiter_pro",
        status: "trialing",
        trialEndsAt,
        nextBillingAt: trialEndsAt,
        currentPeriodStart: now,
        currentPeriodEnd: addDays(plan.billingPeriodDays, trialEndsAt),
        cancelAtPeriodEnd: false,
        cancelledAt: null,
        razorpaySubscriptionId,
        razorpayCustomerId: razorpayCustomerId || null,
      },
    },
    { upsert: true, returnDocument: "after" },
  );

  return sub;
};

export const activatePaidPlan = async ({
  companyId,
  userId,
  planId,
  paymentMeta = {},
}) => {
  const normalized = normalizePlanId(planId);
  const plan = getRecruiterPlan(normalized);
  const now = new Date();

  const sub = await CompanySubscription.findOneAndUpdate(
    { companyId },
    {
      $set: {
        userId,
        planId: normalized,
        status: "active",
        trialEndsAt: null,
        currentPeriodStart: now,
        currentPeriodEnd: addDays(plan.billingPeriodDays, now),
        nextBillingAt: addDays(plan.billingPeriodDays, now),
        cancelAtPeriodEnd: false,
        cancelledAt: null,
        lastPayment: {
          razorpayOrderId: paymentMeta.razorpayOrderId,
          razorpayPaymentId: paymentMeta.razorpayPaymentId,
          razorpaySubscriptionId: paymentMeta.razorpaySubscriptionId,
          amountPaise: paymentMeta.amountPaise,
          paidAt: now,
        },
      },
    },
    { upsert: true, returnDocument: "after" },
  );

  return sub;
};

export const renewSubscriptionPeriod = async ({
  companyId,
  paymentMeta = {},
}) => {
  const sub = await CompanySubscription.findOne({ companyId });
  if (!sub) return null;

  const plan = getRecruiterPlan("recruiter_pro");
  const now = new Date();
  sub.planId = "recruiter_pro";
  sub.status = "active";
  sub.trialEndsAt = null;
  sub.currentPeriodStart = now;
  sub.currentPeriodEnd = addDays(plan.billingPeriodDays, now);
  sub.nextBillingAt = addDays(plan.billingPeriodDays, now);
  sub.lastPayment = {
    razorpayOrderId: paymentMeta.razorpayOrderId,
    razorpayPaymentId: paymentMeta.razorpayPaymentId,
    razorpaySubscriptionId:
      paymentMeta.razorpaySubscriptionId || sub.razorpaySubscriptionId,
    amountPaise: paymentMeta.amountPaise,
    paidAt: now,
  };
  await sub.save();
  return sub;
};

export const cancelSubscriptionLocally = async ({ companyId }) => {
  const plan = getRecruiterPlan("starter");
  const now = new Date();

  return CompanySubscription.findOneAndUpdate(
    { companyId },
    {
      $set: {
        planId: "starter",
        status: "cancelled",
        cancelledAt: now,
        cancelAtPeriodEnd: false,
        trialEndsAt: null,
        nextBillingAt: null,
        razorpaySubscriptionId: null,
        currentPeriodStart: now,
        currentPeriodEnd: addDays(plan.billingPeriodDays, now),
      },
    },
    { returnDocument: "after" },
  );
};

export const getUsageSnapshot = async (companyId) => {
  const sub = await CompanySubscription.findOne({ companyId });
  if (!sub) {
    return { plan: getRecruiterPlan("starter"), usage: {}, limits: {} };
  }

  await resetUsageIfNewMonth(sub);
  const plan = getRecruiterPlan(normalizePlanId(sub.planId));

  const activeJobs = await Jobs.countDocuments({
    companyId,
    status: "published",
  });

  return {
    subscription: sub,
    plan,
    active: isSubscriptionActive(sub),
    isTrialing: sub.status === "trialing",
    trialEndsAt: sub.trialEndsAt,
    nextBillingAt: sub.nextBillingAt,
    usage: {
      activeJobs,
      activeJobsLimit: plan.limits.activeJobs,
      applicationsThisMonth: sub.usage?.applicationsThisMonth || 0,
      applicationsPerMonthLimit: plan.limits.applicationsPerMonth,
    },
    limits: plan.limits,
    remaining: {
      activeJobs: Math.max(0, plan.limits.activeJobs - activeJobs),
      applicationsThisMonth: Math.max(
        0,
        plan.limits.applicationsPerMonth -
          (sub.usage?.applicationsThisMonth || 0),
      ),
    },
  };
};

export const assertCanPublishJob = async (companyId, userId) => {
  const sub = await ensureCompanySubscription(companyId, userId);
  await resetUsageIfNewMonth(sub);

  if (!isSubscriptionActive(sub)) {
    return {
      allowed: false,
      code: "SUBSCRIPTION_EXPIRED",
      message: "Your subscription has expired. Renew to post jobs.",
    };
  }

  const plan = getRecruiterPlan(normalizePlanId(sub.planId));
  const activeJobs = await Jobs.countDocuments({
    companyId,
    status: "published",
  });

  if (activeJobs >= plan.limits.activeJobs) {
    return {
      allowed: false,
      code: "JOB_LIMIT_REACHED",
      message: `Your ${plan.name} plan allows ${plan.limits.activeJobs} active job(s). Upgrade to post more.`,
      plan: plan.id,
      limit: plan.limits.activeJobs,
      current: activeJobs,
    };
  }

  return { allowed: true, plan: plan.id };
};

export const assertCanViewApplication = async (companyId, userId) => {
  const sub = await ensureCompanySubscription(companyId, userId);
  await resetUsageIfNewMonth(sub);

  if (!isSubscriptionActive(sub)) {
    return {
      allowed: false,
      code: "SUBSCRIPTION_EXPIRED",
      message: "Subscription expired. Renew to review applications.",
    };
  }

  const plan = getRecruiterPlan(normalizePlanId(sub.planId));
  const used = sub.usage?.applicationsThisMonth || 0;

  if (used >= plan.limits.applicationsPerMonth) {
    return {
      allowed: false,
      code: "APPLICATION_LIMIT_REACHED",
      message: `Monthly application limit (${plan.limits.applicationsPerMonth}) reached. Upgrade your plan.`,
      plan: plan.id,
    };
  }

  return { allowed: true };
};

export const incrementApplicationUsage = async (companyId) => {
  const sub = await CompanySubscription.findOne({ companyId });
  if (!sub) return;
  await resetUsageIfNewMonth(sub);
  sub.usage.applicationsThisMonth =
    (sub.usage.applicationsThisMonth || 0) + 1;
  await sub.save();
};

export const hasFeature = async (companyId, featureKey) => {
  const sub = await CompanySubscription.findOne({ companyId });
  const plan = getRecruiterPlan(normalizePlanId(sub?.planId || "starter"));
  if (!isSubscriptionActive(sub) && normalizePlanId(sub?.planId) !== "starter") {
    return false;
  }
  return Boolean(plan.limits[featureKey]);
};

export const listPlansForApi = () =>
  Object.values(RECRUITER_PLANS).map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    priceInr: p.priceInr,
    pricePaise: p.pricePaise,
    trialDays: p.trialDays || 0,
    features: p.features,
    limits: p.limits,
  }));
