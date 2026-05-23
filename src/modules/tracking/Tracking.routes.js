import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  trackEvent,
  getTrackingUsers,
  getTrackingUserById,
} from "./Tracking.controllers.js";

const router = Router();

router.post("/event", verifyToken, trackEvent);

router.get(
  "/users",
  verifyToken,
  verifyRole("super-admin"),
  getTrackingUsers,
);

router.get(
  "/users/:id",
  verifyToken,
  verifyRole("super-admin"),
  getTrackingUserById,
);

export default router;
