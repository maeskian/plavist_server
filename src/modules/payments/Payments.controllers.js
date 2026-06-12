import Candidate from "../../models/Candidate.js";
import Payment from "../../models/Payment.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
} from "../../utils/sendResponse.utils.js";
import {
  createSkillRetryOrder,
  createGeneralRetryOrder,
  createAnalysisUnlockOrder,
  verifyPaymentSignature,
  getRazorpayKeyId,
  getRazorpayCheckoutBranding,
} from "../../services/razorpay.service.js";
import Interview from "../../models/Interview.js";
import { CANDIDATE_PAYMENTS } from "../../config/subscriptionPlans.js";
import { getAnalysisUnlockMeta } from "../../helpers/mentorAnalysis.constants.js";

export const getSkillRetryPricing = async (req, res) => {
  return sendSuccessRes(res, 200, "Skill retry pricing", {
    ...CANDIDATE_PAYMENTS.skillInterviewRetry,
    currency: "INR",
    razorpayKeyId: getRazorpayKeyId(),
  });
};

export const createSkillRetryOrderHandler = async (req, res) => {
  try {
    const candidate = await Candidate.findOne({ userId: req.user.id });
    if (!candidate) {
      return sendErrorRes(res, 404, null, "Candidate profile not found");
    }

    const lastSkill =
      candidate.skillInterviews?.[candidate.skillInterviews.length - 1];
    const needsRetry = lastSkill?.status === "failed";

    if (!needsRetry) {
      return sendErrorRes(
        res,
        400,
        null,
        "Skill interview retries are free now. Start the retry after the preparation window ends.",
      );
    }

    // No money should be taken from the candidate for retries.
    return sendErrorRes(
      res,
      400,
      null,
      "Skill interview retries are free now. Start the retry after the preparation window ends.",
    );

    const order = await createSkillRetryOrder({
      candidateId: candidate._id,
      userId: req.user.id,
    });

    await Payment.create({
      userId: req.user.id,
      candidateId: candidate._id,
      type: "skill_interview_retry",
      amountPaise: CANDIDATE_PAYMENTS.skillInterviewRetry.pricePaise,
      razorpayOrderId: order.id,
    });

    return sendSuccessRes(res, 201, "Retry payment order created", {
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: getRazorpayKeyId(),
      priceInr: CANDIDATE_PAYMENTS.skillInterviewRetry.priceInr,
      checkoutBranding: getRazorpayCheckoutBranding(),
    });
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to create retry order");
  }
};

export const getGeneralRetryPricing = async (req, res) => {
  return sendSuccessRes(res, 200, "General retry pricing", {
    ...CANDIDATE_PAYMENTS.generalInterviewRetry,
    currency: "INR",
    razorpayKeyId: getRazorpayKeyId(),
  });
};

export const createGeneralRetryOrderHandler = async (req, res) => {
  try {
    const candidate = await Candidate.findOne({ userId: req.user.id });
    if (!candidate) {
      return sendErrorRes(res, 404, null, "Candidate profile not found");
    }

    const needsRetry = candidate.generalInterview?.status === "failed";

    if (!needsRetry) {
      return sendErrorRes(
        res,
        400,
        null,
        "General interview retries are free now. Start the retry after the preparation window ends.",
      );
    }

    // No money should be taken from the candidate for retries.
    return sendErrorRes(
      res,
      400,
      null,
      "General interview retries are free now. Start the retry after the preparation window ends.",
    );

    const order = await createGeneralRetryOrder({
      candidateId: candidate._id,
      userId: req.user.id,
    });

    await Payment.create({
      userId: req.user.id,
      candidateId: candidate._id,
      type: "general_interview_retry",
      amountPaise: CANDIDATE_PAYMENTS.generalInterviewRetry.pricePaise,
      razorpayOrderId: order.id,
    });

    return sendSuccessRes(res, 201, "General retry payment order created", {
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: getRazorpayKeyId(),
      priceInr: CANDIDATE_PAYMENTS.generalInterviewRetry.priceInr,
      checkoutBranding: getRazorpayCheckoutBranding(),
    });
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to create general retry order");
  }
};

export const verifyGeneralRetryPayment = async (req, res) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return sendValidationRes(res, null, "Razorpay payment fields are required");
    }

    if (
      !verifyPaymentSignature({
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
      })
    ) {
      return sendErrorRes(res, 400, null, "Invalid payment signature");
    }

    const payment = await Payment.findOne({
      razorpayOrderId: razorpay_order_id,
      userId: req.user.id,
      type: "general_interview_retry",
    });

    if (!payment) {
      return sendErrorRes(res, 404, null, "Payment not found");
    }

    if (payment.status === "paid") {
      const candidate = await Candidate.findById(payment.candidateId);
      return sendSuccessRes(res, 200, "Already verified", {
        generalRetryCredits: candidate?.generalRetryCredits || 0,
      });
    }

    payment.status = "paid";
    payment.razorpayPaymentId = razorpay_payment_id;
    payment.razorpaySignature = razorpay_signature;
    payment.paidAt = new Date();
    await payment.save();

    const candidate = await Candidate.findByIdAndUpdate(
      payment.candidateId,
      { $inc: { generalRetryCredits: 1 } },
      { new: true },
    );

    if (!candidate) {
      return sendErrorRes(res, 404, null, "Candidate not found");
    }

    return sendSuccessRes(res, 200, "General retry unlocked", {
      generalRetryCredits: candidate.generalRetryCredits,
      message:
        "You can retry your general interview from onboarding.",
    });
  } catch (error) {
    return sendErrorRes(res, 500, error, "Payment verification failed");
  }
};

export const verifySkillRetryPayment = async (req, res) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return sendValidationRes(res, null, "Razorpay payment fields are required");
    }

    if (
      !verifyPaymentSignature({
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
      })
    ) {
      return sendErrorRes(res, 400, null, "Invalid payment signature");
    }

    const payment = await Payment.findOne({
      razorpayOrderId: razorpay_order_id,
      userId: req.user.id,
      type: "skill_interview_retry",
    });

    if (!payment) {
      return sendErrorRes(res, 404, null, "Payment not found");
    }

    if (payment.status === "paid") {
      const candidate = await Candidate.findById(payment.candidateId);
      return sendSuccessRes(res, 200, "Already verified", {
        skillRetryCredits: candidate?.skillRetryCredits || 0,
      });
    }

    payment.status = "paid";
    payment.razorpayPaymentId = razorpay_payment_id;
    payment.razorpaySignature = razorpay_signature;
    payment.paidAt = new Date();
    await payment.save();

    const candidate = await Candidate.findByIdAndUpdate(
      payment.candidateId,
      { $inc: { skillRetryCredits: 1 } },
      { new: true },
    );

    if (!candidate) {
      return sendErrorRes(res, 404, null, "Candidate not found");
    }

    return sendSuccessRes(res, 200, "Skill retry unlocked", {
      skillRetryCredits: candidate.skillRetryCredits,
      message:
        "You can start your skill interview again from your dashboard.",
    });
  } catch (error) {
    return sendErrorRes(res, 500, error, "Payment verification failed");
  }
};

export const getAnalysisUnlockPricing = async (req, res) => {
  const { interviewId } = req.query;
  if (!interviewId) {
    return sendValidationRes(res, null, "interviewId is required");
  }

  try {
    const candidate = await Candidate.findOne({ userId: req.user.id });
    if (!candidate) {
      return sendErrorRes(res, 404, null, "Candidate profile not found");
    }

    const interview = await Interview.findOne({
      _id: interviewId,
      candidateId: candidate._id,
    });

    if (!interview) {
      return sendErrorRes(res, 404, null, "Interview not found");
    }

    const mentor = interview.candidateMentorAnalysis || {};
    if (mentor.status !== "ready") {
      return sendErrorRes(res, 400, null, "Analysis is not ready yet");
    }
    if (mentor.isUnlocked) {
      return sendSuccessRes(res, 200, "Already unlocked", { isUnlocked: true });
    }
    if (!mentor.requiresPayment) {
      return sendSuccessRes(res, 200, "Free analysis", {
        isUnlocked: true,
        priceInr: 0,
      });
    }

    const { pricingKey, paymentType } = getAnalysisUnlockMeta(
      interview.interviewType,
    );

    return sendSuccessRes(res, 200, "Analysis unlock pricing", {
      ...CANDIDATE_PAYMENTS[pricingKey],
      currency: "INR",
      razorpayKeyId: getRazorpayKeyId(),
      interviewId,
      paymentType,
    });
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to fetch pricing");
  }
};

export const createAnalysisUnlockOrderHandler = async (req, res) => {
  try {
    const { interviewId } = req.body;
    if (!interviewId) {
      return sendValidationRes(res, null, "interviewId is required");
    }

    const candidate = await Candidate.findOne({ userId: req.user.id });
    if (!candidate) {
      return sendErrorRes(res, 404, null, "Candidate profile not found");
    }

    const interview = await Interview.findOne({
      _id: interviewId,
      candidateId: candidate._id,
    });

    if (!interview) {
      return sendErrorRes(res, 404, null, "Interview not found");
    }

    const mentor = interview.candidateMentorAnalysis || {};
    if (mentor.status !== "ready") {
      return sendErrorRes(res, 400, null, "Analysis is not ready yet");
    }
    if (mentor.isUnlocked) {
      return sendSuccessRes(res, 200, "Already unlocked", { isUnlocked: true });
    }
    if (!mentor.requiresPayment) {
      return sendErrorRes(res, 400, null, "This analysis is free — no payment needed");
    }

    const { pricingKey, paymentType } = getAnalysisUnlockMeta(
      interview.interviewType,
    );

    const order = await createAnalysisUnlockOrder({
      candidateId: candidate._id,
      userId: req.user.id,
      interviewId,
      paymentType,
    });

    await Payment.create({
      userId: req.user.id,
      candidateId: candidate._id,
      type: paymentType,
      amountPaise: CANDIDATE_PAYMENTS[pricingKey].pricePaise,
      razorpayOrderId: order.id,
      metadata: { interviewId },
    });

    return sendSuccessRes(res, 201, "Analysis unlock order created", {
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: getRazorpayKeyId(),
      priceInr: CANDIDATE_PAYMENTS[pricingKey].priceInr,
      interviewId,
      checkoutBranding: getRazorpayCheckoutBranding(),
    });
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to create analysis order");
  }
};

export const verifyAnalysisUnlockPayment = async (req, res) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      interviewId,
    } = req.body;

    if (
      !razorpay_order_id ||
      !razorpay_payment_id ||
      !razorpay_signature ||
      !interviewId
    ) {
      return sendValidationRes(res, null, "Payment fields and interviewId required");
    }

    if (
      !verifyPaymentSignature({
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
      })
    ) {
      return sendErrorRes(res, 400, null, "Invalid payment signature");
    }

    const payment = await Payment.findOne({
      razorpayOrderId: razorpay_order_id,
      userId: req.user.id,
      type: {
        $in: [
          "general_analysis_unlock",
          "skill_analysis_unlock",
          "job_analysis_unlock",
        ],
      },
      "metadata.interviewId": interviewId,
    });

    if (!payment) {
      return sendErrorRes(res, 404, null, "Payment not found");
    }

    if (payment.status === "paid") {
      return sendSuccessRes(res, 200, "Already verified", { isUnlocked: true });
    }

    payment.status = "paid";
    payment.razorpayPaymentId = razorpay_payment_id;
    payment.razorpaySignature = razorpay_signature;
    payment.paidAt = new Date();
    await payment.save();

    await Interview.findByIdAndUpdate(interviewId, {
      $set: {
        "candidateMentorAnalysis.isUnlocked": true,
        "candidateMentorAnalysis.unlockedAt": new Date(),
        "candidateMentorAnalysis.paymentId": payment._id,
      },
    });

    return sendSuccessRes(res, 200, "Analysis unlocked", {
      isUnlocked: true,
      interviewId,
    });
  } catch (error) {
    return sendErrorRes(res, 500, error, "Payment verification failed");
  }
};

export const razorpayWebhook = async (req, res) => {
  try {
  const signature = req.headers["x-razorpay-signature"];
  const rawBody =
    req.rawBody || (typeof req.body === "string" ? req.body : JSON.stringify(req.body));

  const { verifyWebhookSignature } = await import(
    "../../services/razorpay.service.js"
  );
  const { handleSubscriptionEvent } = await import(
    "../../services/subscriptionWebhook.handlers.js"
  );

  if (
    process.env.RAZORPAY_WEBHOOK_SECRET &&
    !verifyWebhookSignature(rawBody, signature)
  ) {
    return res.status(400).json({ success: false, message: "Invalid webhook" });
  }

  const event = typeof req.body === "object" ? req.body : JSON.parse(rawBody);
  const eventName = event?.event;

  if (eventName?.startsWith("subscription.")) {
    try {
      await handleSubscriptionEvent(eventName, event?.payload || {});
    } catch (subErr) {
      console.error("[Webhook] subscription handler:", subErr.message);
    }
  }

  const paymentEntity = event?.payload?.payment?.entity;

  if (eventName === "payment.captured" && paymentEntity?.order_id) {
    const existing = await Payment.findOne({
      razorpayOrderId: paymentEntity.order_id,
    });
    if (existing && existing.status !== "paid") {
      existing.status = "paid";
      existing.razorpayPaymentId = paymentEntity.id;
      existing.paidAt = new Date();
      await existing.save();

      const interviewId = existing.metadata?.interviewId;
      if (
        interviewId &&
        (existing.type === "general_analysis_unlock" ||
          existing.type === "skill_analysis_unlock" ||
          existing.type === "job_analysis_unlock")
      ) {
        await Interview.findByIdAndUpdate(interviewId, {
          $set: {
            "candidateMentorAnalysis.isUnlocked": true,
            "candidateMentorAnalysis.unlockedAt": new Date(),
            "candidateMentorAnalysis.paymentId": existing._id,
          },
        });
      }
    }
  }

  return res.status(200).json({ success: true });
  } catch (error) {
    console.error("[Webhook]", error);
    return res.status(500).json({ success: false });
  }
};
