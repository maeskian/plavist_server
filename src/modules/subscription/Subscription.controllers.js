import Company from "../../models/Company.js";
import Payment from "../../models/Payment.js";
import User from "../../models/User.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
} from "../../utils/sendResponse.utils.js";
import {
  listPlansForApi,
  getSubscriptionForUser,
  getUsageSnapshot,
  activateTrialSubscription,
  cancelSubscriptionLocally,
  ensureCompanySubscription,
} from "../../services/subscription.service.js";
import {
  createRazorpayCustomer,
  createRecruiterGrowthSubscription,
  cancelRazorpaySubscription,
  fetchRazorpaySubscription,
  getRazorpayKeyId,
  getRazorpayCheckoutBranding,
  verifySubscriptionPaymentSignature,
} from "../../services/razorpay.service.js";
import {
  getRecruiterPlan,
  PAID_RECRUITER_PLAN_IDS,
  normalizePlanId,
} from "../../config/subscriptionPlans.js";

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

/** Start 14-day trial — creates Razorpay subscription (charge after trial) */
export const startTrialSubscription = async (req, res) => {
  try {
    const company = await Company.findOne({ createdBy: req.user.id });
    if (!company) {
      return sendErrorRes(res, 404, null, "Company not found");
    }

    const existing = await ensureCompanySubscription(company._id, req.user.id);
    const normalizedPlan = normalizePlanId(existing.planId);
    if (
      existing.status === "trialing" ||
      (existing.status === "active" &&
        PAID_RECRUITER_PLAN_IDS.includes(normalizedPlan))
    ) {
      return sendErrorRes(
        res,
        400,
        null,
        "You already have an active paid subscription or trial.",
      );
    }

    const user = await User.findById(req.user.id);
    let customerId = existing.razorpayCustomerId;

    if (!customerId) {
      const customer = await createRazorpayCustomer({
        name: user?.name || company.name,
        email: user?.email,
        contact: user?.phone,
      });
      customerId = customer.id;
      existing.razorpayCustomerId = customerId;
      await existing.save();
    }

    const rzSub = await createRecruiterGrowthSubscription({
      companyId: company._id,
      userId: req.user.id,
      customerId,
    });

    existing.razorpaySubscriptionId = rzSub.id;
    existing.status = "pending";
    await existing.save();

    const plan = getRecruiterPlan("recruiter_growth");

    await Payment.create({
      userId: req.user.id,
      companyId: company._id,
      type: "subscription_upgrade",
      planId: "recruiter_growth",
      amountPaise: 0,
      razorpayOrderId: `sub_${rzSub.id}`,
      metadata: {
        razorpaySubscriptionId: rzSub.id,
        phase: "trial",
      },
    });

    return sendSuccessRes(res, 201, "Subscription created — complete checkout", {
      subscriptionId: rzSub.id,
      keyId: getRazorpayKeyId(),
      planId: "recruiter_growth",
      planName: plan.name,
      priceInr: plan.priceInr,
      trialDays: plan.trialDays,
      amount: 0,
      currency: "INR",
      checkoutType: "subscription",
      checkoutBranding: getRazorpayCheckoutBranding(),
    });
  } catch (error) {
    console.error("[startTrialSubscription]", error);
    return sendErrorRes(
      res,
      500,
      error,
      error.message || "Failed to start subscription",
    );
  }
};

export const verifySubscriptionCheckout = async (req, res) => {
  try {
    const {
      razorpay_subscription_id,
      razorpay_payment_id,
      razorpay_signature,
    } = req.body;

    if (!razorpay_subscription_id) {
      return sendValidationRes(res, null, "razorpay_subscription_id is required");
    }

    const sig =
      req.body.razorpay_signature || req.body.razorpay_subscription_signature;
    if (razorpay_payment_id && sig) {
      const valid = verifySubscriptionPaymentSignature({
        razorpay_subscription_id,
        razorpay_payment_id,
        razorpay_signature: sig,
      });
      if (!valid) {
        return sendErrorRes(res, 400, null, "Invalid payment signature");
      }
    }

    const company = await Company.findOne({ createdBy: req.user.id });
    if (!company) {
      return sendErrorRes(res, 404, null, "Company not found");
    }

    let rzSub;
    try {
      rzSub = await fetchRazorpaySubscription(razorpay_subscription_id);
    } catch {
      rzSub = { id: razorpay_subscription_id, customer_id: null };
    }

    const sub = await activateTrialSubscription({
      companyId: company._id,
      userId: req.user.id,
      razorpaySubscriptionId: razorpay_subscription_id,
      razorpayCustomerId: rzSub.customer_id,
    });

    const plan = getRecruiterPlan("recruiter_growth");

    return sendSuccessRes(res, 200, "Trial started", {
      subscription: sub,
      plan,
      invoice: {
        invoiceNumber: `PLV-${Date.now()}`,
        amountInr: 0,
        description: "Growth plan — 14-day free trial (no charge today)",
        paidAt: new Date().toISOString(),
        razorpaySubscriptionId: razorpay_subscription_id,
        razorpayPaymentId: razorpay_payment_id || null,
      },
    });
  } catch (error) {
    return sendErrorRes(res, 500, error, "Subscription verification failed");
  }
};

export const cancelMySubscription = async (req, res) => {
  try {
    const company = await Company.findOne({ createdBy: req.user.id });
    if (!company) {
      return sendErrorRes(res, 404, null, "Company not found");
    }

    const data = await getSubscriptionForUser(req.user.id);
    const rzId = data?.subscription?.razorpaySubscriptionId;

    if (rzId) {
      try {
        await cancelRazorpaySubscription(rzId, false);
      } catch (e) {
        console.warn("[cancelMySubscription] Razorpay cancel:", e.message);
      }
    }

    const sub = await cancelSubscriptionLocally({ companyId: company._id });

    return sendSuccessRes(res, 200, "Subscription cancelled", {
      subscription: sub,
      message:
        "Your subscription has been cancelled. You will not be charged if you were still in the free trial.",
    });
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to cancel subscription");
  }
};

/** @deprecated — redirects clients to startTrialSubscription */
export const createUpgradeOrder = async (req, res) => {
  return startTrialSubscription(req, res);
};

/** @deprecated */
export const verifyUpgradePayment = async (req, res) => {
  if (req.body.razorpay_subscription_id) {
    return verifySubscriptionCheckout(req, res);
  }
  return sendValidationRes(
    res,
    null,
    "Use subscription checkout flow. Call /subscriptions/start-trial instead.",
  );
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
