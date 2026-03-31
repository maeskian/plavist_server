import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  getPlatformConfig,
  joinWaitlist,
  checkEmailStatus,
  createPaymentOrder,
  verifyPayment,
  getAllWaitlist,
  getWaitlistStats,
  getWaitlistEntry,
  approveEarlyAccess,
  rejectEntry,
  updateAdminNotes,
  deleteWaitlistEntry,
  getAdminConfig,
  updateConfig,
} from "./Waitlist.controllers.js";

const router = Router();

// ---------------------------------------------------------------------------
// PUBLIC – no auth required
// ---------------------------------------------------------------------------
router.get("/platform-config", getPlatformConfig);
router.post("/join", joinWaitlist);
router.get("/check/:email", checkEmailStatus);
router.post("/payment/order", createPaymentOrder);
router.post("/payment/verify", verifyPayment);

// ---------------------------------------------------------------------------
// SUPER ADMIN only
// ---------------------------------------------------------------------------
router.get(
  "/admin/config",
  verifyToken,
  verifyRole("super-admin"),
  getAdminConfig,
);
router.put(
  "/admin/config",
  verifyToken,
  verifyRole("super-admin"),
  updateConfig,
);
router.get(
  "/admin/stats",
  verifyToken,
  verifyRole("super-admin"),
  getWaitlistStats,
);
router.get(
  "/admin/all",
  verifyToken,
  verifyRole("super-admin"),
  getAllWaitlist,
);
router.get(
  "/admin/:id",
  verifyToken,
  verifyRole("super-admin"),
  getWaitlistEntry,
);
router.patch(
  "/admin/:id/approve",
  verifyToken,
  verifyRole("super-admin"),
  approveEarlyAccess,
);
router.patch(
  "/admin/:id/reject",
  verifyToken,
  verifyRole("super-admin"),
  rejectEntry,
);
router.patch(
  "/admin/:id/notes",
  verifyToken,
  verifyRole("super-admin"),
  updateAdminNotes,
);
router.delete(
  "/admin/:id",
  verifyToken,
  verifyRole("super-admin"),
  deleteWaitlistEntry,
);

export default router;
