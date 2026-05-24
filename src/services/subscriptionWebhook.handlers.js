import CompanySubscription from "../models/CompanySubscription.js";
import Payment from "../models/Payment.js";
import {
  activateTrialSubscription,
  renewSubscriptionPeriod,
  cancelSubscriptionLocally,
} from "./subscription.service.js";
import { getRecruiterPlan } from "../config/subscriptionPlans.js";

const addDays = (days, from = new Date()) => {
  const end = new Date(from);
  end.setDate(end.getDate() + days);
  return end;
};

async function findSubByRazorpayId(subscriptionId) {
  return CompanySubscription.findOne({ razorpaySubscriptionId: subscriptionId });
}

export async function handleSubscriptionAuthenticated(entity) {
  const subscriptionId = entity.id;
  const notes = entity.notes || {};
  const companyId = notes.companyId;
  const userId = notes.userId;
  const customerId = entity.customer_id;

  if (!companyId || !userId) {
    const existing = await findSubByRazorpayId(subscriptionId);
    if (!existing) {
      console.warn(
        "[Webhook] subscription.authenticated missing companyId in notes",
      );
      return;
    }
    return activateTrialSubscription({
      companyId: existing.companyId,
      userId: existing.userId,
      razorpaySubscriptionId: subscriptionId,
      razorpayCustomerId: customerId,
    });
  }

  await activateTrialSubscription({
    companyId,
    userId,
    razorpaySubscriptionId: subscriptionId,
    razorpayCustomerId: customerId,
  });
}

export async function handleSubscriptionActivated(entity) {
  const subscriptionId = entity.id;
  let sub = await findSubByRazorpayId(subscriptionId);
  if (!sub) return;

  if (sub.status !== "trialing") {
    sub.status = "active";
    await sub.save();
  }
}

export async function handleSubscriptionCharged(entity, paymentEntity) {
  const subscriptionId = entity.id;
  const sub = await findSubByRazorpayId(subscriptionId);
  if (!sub) return;

  const plan = getRecruiterPlan("recruiter_pro");
  const amountPaise = paymentEntity?.amount || plan.pricePaise;

  await renewSubscriptionPeriod({
    companyId: sub.companyId,
    paymentMeta: {
      razorpayPaymentId: paymentEntity?.id,
      razorpaySubscriptionId: subscriptionId,
      amountPaise,
    },
  });

  if (paymentEntity?.id) {
    await Payment.findOneAndUpdate(
      {
        razorpayOrderId: `sub_${subscriptionId}`,
        status: { $ne: "paid" },
      },
      {
        $set: {
          status: "paid",
          razorpayPaymentId: paymentEntity.id,
          paidAt: new Date(),
          amountPaise,
        },
      },
    ).catch(() => {});
  }
}

export async function handleSubscriptionCancelled(entity) {
  const subscriptionId = entity.id;
  const sub = await findSubByRazorpayId(subscriptionId);
  if (!sub) return;

  await cancelSubscriptionLocally({ companyId: sub.companyId });
}

export async function handleSubscriptionHalted(entity) {
  const subscriptionId = entity.id;
  const sub = await findSubByRazorpayId(subscriptionId);
  if (!sub) return;

  sub.status = "past_due";
  await sub.save();
}

export async function handleSubscriptionEvent(event, payload) {
  const entity = payload?.subscription?.entity;
  if (!entity?.id) return;

  switch (event) {
    case "subscription.authenticated":
      await handleSubscriptionAuthenticated(entity);
      break;
    case "subscription.activated":
      await handleSubscriptionActivated(entity);
      break;
    case "subscription.charged":
      await handleSubscriptionCharged(
        entity,
        payload?.payment?.entity,
      );
      break;
    case "subscription.cancelled":
    case "subscription.completed":
      await handleSubscriptionCancelled(entity);
      break;
    case "subscription.halted":
    case "subscription.pending":
      if (event === "subscription.halted") {
        await handleSubscriptionHalted(entity);
      }
      break;
    default:
      break;
  }
}
