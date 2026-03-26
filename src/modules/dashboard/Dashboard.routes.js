import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  getCompanyDashboard,
  getSuperAdminDashboard,
} from "./Dashboard.controllers.js";

const router = Router();

// Company dashboard — admin sees their own company stats
router.get("/company", verifyToken, verifyRole("admin"), getCompanyDashboard);

// Platform-wide dashboard — super admin only
router.get(
  "/admin",
  verifyToken,
  verifyRole("super-admin"),
  getSuperAdminDashboard,
);

export default router;
