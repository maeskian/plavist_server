import Payment from "../../models/Payment.js";
import Company from "../../models/Company.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
} from "../../utils/sendResponse.utils.js";
import {
  listPlansForApi,
  getSubscriptionForUser,
  getUsageSnapshot,
  activatePaidPlan,
  ensureCompanySubscription,
} from "../../services/subscription.service.js";
import {
  createSubscriptionOrder,
  verifyPaymentSignature,
  getRazorpayKeyId,
} from "../../services/razorpay.service.js";
import { getRecruiterPlan, PAID_RECRUITER_PLAN_IDS } from "../../config/subscriptionPlans.js";

export const getPlans = async (req, res) => {
  return sendSuccessRes(res, 200, "Plans fetched", {
    plans: listPlansForApi(),
    currency: "INR",
  });
};

export const getMySubscription = async (req, res) => {
  try {
    const data = await getSubscriptionForUser(req.user.id);
    if (!data) {
      return sendErrorRes(
        res,
        404,
        null,
        "Create a company first to manage subscriptions.",
      );
    }

    const usage = await getUsageSnapshot(data.company._id);

    return sendSuccessRes(res, 200, "Subscription fetched", {
      company: data.company,
      subscription: data.subscription,
      plan: data.plan,
      usage,
      razorpayKeyId: getRazorpayKeyId(),
    });
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to fetch subscription");
  }
};

export const createUpgradeOrder = async (req, res) => {
  try {
    const { planId } = req.body;
    if (!planId || !PAID_RECRUITER_PLAN_IDS.includes(planId)) {
      return sendValidationRes(
        res,
        null,
        "planId must be premium, growth, or scale",
      );
    }

    const company = await Company.findOne({ createdBy: req.user.id });
    if (!company) {
      return sendErrorRes(res, 404, null, "Company not found");
    }

    await ensureCompanySubscription(company._id, req.user.id);

    const order = await createSubscriptionOrder({
      companyId: company._id,
      userId: req.user.id,
      planId,
    });

    const plan = getRecruiterPlan(planId);

    await Payment.create({
      userId: req.user.id,
      companyId: company._id,
      type: "subscription_upgrade",
      planId,
      amountPaise: plan.pricePaise,
      razorpayOrderId: order.id,
      metadata: { planId },
    });

    return sendSuccessRes(res, 201, "Payment order created", {
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: getRazorpayKeyId(),
      planId,
      planName: plan.name,
      priceInr: plan.priceInr,
    });
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to create payment order");
  }
};

export const verifyUpgradePayment = async (req, res) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      planId,
    } = req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return sendValidationRes(res, null, "Razorpay payment fields are required");
    }

    if (!verifyPaymentSignature({
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    })) {
      return sendErrorRes(res, 400, null, "Invalid payment signature");
    }

    const payment = await Payment.findOne({
      razorpayOrderId: razorpay_order_id,
      userId: req.user.id,
    });

    if (!payment) {
      return sendErrorRes(res, 404, null, "Payment record not found");
    }

    if (payment.status === "paid") {
      return sendSuccessRes(res, 200, "Already verified", { alreadyPaid: true });
    }

    const resolvedPlanId = planId || payment.planId;
    if (!PAID_RECRUITER_PLAN_IDS.includes(resolvedPlanId)) {
      return sendValidationRes(res, null, "Invalid plan");
    }

    payment.status = "paid";
    payment.razorpayPaymentId = razorpay_payment_id;
    payment.razorpaySignature = razorpay_signature;
    payment.paidAt = new Date();
    await payment.save();

    const subscription = await activatePaidPlan({
      companyId: payment.companyId,
      userId: req.user.id,
      planId: resolvedPlanId,
      paymentMeta: {
        razorpayOrderId: razorpay_order_id,
        razorpayPaymentId: razorpay_payment_id,
        amountPaise: payment.amountPaise,
      },
    });

    const plan = getRecruiterPlan(resolvedPlanId);

    return sendSuccessRes(res, 200, "Subscription activated", {
      subscription,
      plan,
    });
  } catch (error) {
    return sendErrorRes(res, 500, error, "Payment verification failed");
  }
};

export const getUsage = async (req, res) => {
  try {
    const company = await Company.findOne({ createdBy: req.user.id });
    if (!company) {
      return sendErrorRes(res, 404, null, "Company not found");
    }
    const usage = await getUsageSnapshot(company._id);
    return sendSuccessRes(res, 200, "Usage fetched", usage);
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to fetch usage");
  }
};
