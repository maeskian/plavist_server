import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  getSkillRetryPricing,
  createSkillRetryOrderHandler,
  verifySkillRetryPayment,
} from "./Payments.controllers.js";

const router = Router();

router.get(
  "/skill-retry/pricing",
  getSkillRetryPricing,
);

router.post(
  "/skill-retry/order",
  verifyToken,
  verifyRole("candidate"),
  createSkillRetryOrderHandler,
);

router.post(
  "/skill-retry/verify",
  verifyToken,
  verifyRole("candidate"),
  verifySkillRetryPayment,
);

export default router;
