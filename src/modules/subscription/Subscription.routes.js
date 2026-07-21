// Subscription HTTP routes.
import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  getPlans,
  getMySubscription,
  startTrialSubscription,
  verifySubscriptionCheckout,
  cancelMySubscription,
  createUpgradeOrder,
  verifyUpgradePayment,
  getUsage,
} from "./Subscription.controllers.js";
import { getAllSubscriptionsAdmin } from "./Subscription.admin.controllers.js";

const router = Router();

router.get(
  "/admin",
  verifyToken,
  verifyRole("super-admin"),
  getAllSubscriptionsAdmin,
);

router.get("/plans", getPlans);

router.get(
  "/me",
  verifyToken,
  verifyRole("admin"),
  getMySubscription,
);

router.get(
  "/usage",
  verifyToken,
  verifyRole("admin"),
  getUsage,
);

router.post(
  "/start-trial",
  verifyToken,
  verifyRole("admin"),
  startTrialSubscription,
);

router.post(
  "/verify",
  verifyToken,
  verifyRole("admin"),
  verifySubscriptionCheckout,
);

router.post(
  "/cancel",
  verifyToken,
  verifyRole("admin"),
  cancelMySubscription,
);

router.post(
  "/upgrade/order",
  verifyToken,
  verifyRole("admin"),
  createUpgradeOrder,
);

router.post(
  "/upgrade/verify",
  verifyToken,
  verifyRole("admin"),
  verifyUpgradePayment,
);

export default router;
