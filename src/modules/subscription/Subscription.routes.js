import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  getPlans,
  getMySubscription,
  createUpgradeOrder,
  verifyUpgradePayment,
  getUsage,
} from "./Subscription.controllers.js";

const router = Router();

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
