// Multi-stage interview HTTP routes (create invite + stage advance).
import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import { createInterview } from "./InterviewCreate.controller.js";
import { completeStage } from "./StageAdvance.controller.js";

const router = Router();

router.post("/", verifyToken, verifyRole("admin"), createInterview);
router.post(
  "/:token/stage/complete",
  verifyToken,
  verifyRole("candidate", "admin"),
  completeStage,
);

export default router;
