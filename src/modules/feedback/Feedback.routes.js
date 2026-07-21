// Post-interview feedback and admin feedback listing routes.

import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  submitInterviewFeedback,
  getFeedbackAdmin,
} from "./Feedback.controllers.js";

const router = Router();

router.post(
  "/interview/:token",
  verifyToken,
  verifyRole("candidate"),
  submitInterviewFeedback,
);

router.get(
  "/admin",
  verifyToken,
  verifyRole("super-admin"),
  getFeedbackAdmin,
);

export default router;
