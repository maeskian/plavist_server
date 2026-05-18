import crypto from "crypto";
import Razorpay from "razorpay";
import {
  getRecruiterPlan,
  CANDIDATE_PAYMENTS,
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
