// Candidate payment and super-admin payment routes.
import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  getSkillRetryPricing,
  createSkillRetryOrderHandler,
  verifySkillRetryPayment,
  getGeneralRetryPricing,
  createGeneralRetryOrderHandler,
  verifyGeneralRetryPayment,
  getAnalysisUnlockPricing,
  createAnalysisUnlockOrderHandler,
  verifyAnalysisUnlockPayment,
} from "./Payments.controllers.js";
import {
  getAllPaymentsAdmin,
  getPaymentsStatsAdmin,
} from "./Payments.admin.controllers.js";

const router = Router();

router.get(
  "/admin",
  verifyToken,
  verifyRole("super-admin"),
  getAllPaymentsAdmin,
);

router.get(
  "/admin/stats",
  verifyToken,
  verifyRole("super-admin"),
  getPaymentsStatsAdmin,
);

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

router.get("/general-retry/pricing", getGeneralRetryPricing);

router.post(
  "/general-retry/order",
  verifyToken,
  verifyRole("candidate"),
  createGeneralRetryOrderHandler,
);

router.post(
  "/general-retry/verify",
  verifyToken,
  verifyRole("candidate"),
  verifyGeneralRetryPayment,
);

router.get(
  "/analysis-unlock/pricing",
  verifyToken,
  verifyRole("candidate"),
  getAnalysisUnlockPricing,
);

router.post(
  "/analysis-unlock/order",
  verifyToken,
  verifyRole("candidate"),
  createAnalysisUnlockOrderHandler,
);

router.post(
  "/analysis-unlock/verify",
  verifyToken,
  verifyRole("candidate"),
  verifyAnalysisUnlockPayment,
);

export default router;
