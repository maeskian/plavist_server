import crypto from "crypto";
import Razorpay from "razorpay";
import {
  getRecruiterPlan,
  CANDIDATE_PAYMENTS,
  getRazorpayPlanIdForGrowth,
  RECRUITER_TRIAL_DAYS,
} from "../config/subscriptionPlans.js";

let razorpayInstance = null;

export const getRazorpay = () => {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    throw new Error(
      "Razorpay keys missing. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in .env",
    );
  }
  if (!razorpayInstance) {
    razorpayInstance = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });
  }
  return razorpayInstance;
};

export const getRazorpayKeyId = () => process.env.RAZORPAY_KEY_ID;

/** Branding for Razorpay Checkout.js modal (header title). */
export const getRazorpayCheckoutBranding = () => {
  const product = process.env.PLAVIST_PRODUCT_NAME || "Plavist";
  const legal = process.env.SUMICHA_LEGAL_NAME || "Sumicha";
  return {
    checkoutName:
      process.env.RAZORPAY_CHECKOUT_DISPLAY_NAME || product || "Plavist",
    legalEntity: legal,
    productName: product,
    checkoutDescription: `${product} by ${legal}`,
    image: process.env.RAZORPAY_CHECKOUT_LOGO_URL || "",
  };
};

export const verifyPaymentSignature = ({
  razorpay_order_id,
  razorpay_payment_id,
  razorpay_signature,
}) => {
  const body = `${razorpay_order_id}|${razorpay_payment_id}`;
  const expected = crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
    .update(body)
    .digest("hex");
  return expected === razorpay_signature;
};

export const verifySubscriptionPaymentSignature = ({
  razorpay_subscription_id,
  razorpay_payment_id,
  razorpay_signature,
}) => {
  const body = `${razorpay_payment_id}|${razorpay_subscription_id}`;
  const expected = crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
    .update(body)
    .digest("hex");
  return expected === razorpay_signature;
};

export const verifyWebhookSignature = (rawBody, signature) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return false;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");
  return expected === signature;
};

export const createRazorpayOrder = async ({
  amountPaise,
  receipt,
  notes = {},
}) => {
  const razorpay = getRazorpay();
  return razorpay.orders.create({
    amount: amountPaise,
    currency: "INR",
    receipt: receipt.slice(0, 40),
    notes,
  });
};

/** @deprecated Use createRecruiterProSubscription for recurring billing */
export const createSubscriptionOrder = async ({
  companyId,
  userId,
  planId,
}) => {
  const plan = getRecruiterPlan(planId);
  if (!plan.pricePaise) {
    throw new Error("This plan is free — no payment required");
  }
  return createRazorpayOrder({
    amountPaise: plan.pricePaise,
    receipt: `sub_${planId}_${Date.now()}`,
    notes: {
      type: "subscription_upgrade",
      planId,
      companyId: companyId.toString(),
      userId: userId.toString(),
    },
  });
};

export const createRazorpayCustomer = async ({ name, email, contact }) => {
  const razorpay = getRazorpay();
  return razorpay.customers.create({
    name: name || "Recruiter",
    email,
    contact: contact || undefined,
    fail_existing: "0",
  });
};

/**
 * Create Growth subscription; first charge delayed until after trial.
 */
export const createRecruiterGrowthSubscription = async ({
  companyId,
  userId,
  customerId,
}) => {
  const razorpayPlanId = getRazorpayPlanIdForGrowth();
  if (!razorpayPlanId) {
    throw new Error(
      "RAZORPAY_PLAN_RECRUITER_GROWTH is not configured. Create a ₹2999/mo plan in Razorpay and set the env var.",
    );
  }

  const trialSeconds = RECRUITER_TRIAL_DAYS * 24 * 60 * 60;
  const startAt = Math.floor(Date.now() / 1000) + trialSeconds;

  const razorpay = getRazorpay();
  const payload = {
    plan_id: razorpayPlanId,
    total_count: 120,
    customer_notify: 1,
    start_at: startAt,
    notes: {
      type: "recruiter_growth_subscription",
      planId: "recruiter_growth",
      companyId: companyId.toString(),
      userId: userId.toString(),
    },
  };

  if (customerId) {
    payload.customer_id = customerId;
  }

  return razorpay.subscriptions.create(payload);
};

/** @deprecated alias */
export const createRecruiterProSubscription = createRecruiterGrowthSubscription;

export const cancelRazorpaySubscription = async (
  subscriptionId,
  cancelAtCycleEnd = false,
) => {
  const razorpay = getRazorpay();
  return razorpay.subscriptions.cancel(subscriptionId, cancelAtCycleEnd);
};

export const fetchRazorpaySubscription = async (subscriptionId) => {
  const razorpay = getRazorpay();
  return razorpay.subscriptions.fetch(subscriptionId);
};

export const createSkillRetryOrder = async ({ candidateId, userId }) => {
  const { pricePaise } = CANDIDATE_PAYMENTS.skillInterviewRetry;
  return createRazorpayOrder({
    amountPaise: pricePaise,
    receipt: `skill_retry_${Date.now()}`,
    notes: {
      type: "skill_interview_retry",
      candidateId: candidateId.toString(),
      userId: userId.toString(),
    },
  });
};

export const createGeneralRetryOrder = async ({ candidateId, userId }) => {
  const { pricePaise } = CANDIDATE_PAYMENTS.generalInterviewRetry;
  return createRazorpayOrder({
    amountPaise: pricePaise,
    receipt: `general_retry_${Date.now()}`,
    notes: {
      type: "general_interview_retry",
      candidateId: candidateId.toString(),
      userId: userId.toString(),
    },
  });
};

export const createAnalysisUnlockOrder = async ({
  candidateId,
  userId,
  interviewId,
  paymentType,
}) => {
  const pricingKey =
    paymentType === "general_analysis_unlock"
      ? "generalAnalysisUnlock"
      : paymentType === "job_analysis_unlock"
        ? "jobAnalysisUnlock"
        : "skillAnalysisUnlock";
  const { pricePaise } = CANDIDATE_PAYMENTS[pricingKey];
  return createRazorpayOrder({
    amountPaise: pricePaise,
    receipt: `analysis_${Date.now()}`,
    notes: {
      type: paymentType,
      candidateId: candidateId.toString(),
      userId: userId.toString(),
      interviewId: interviewId.toString(),
    },
  });
};
