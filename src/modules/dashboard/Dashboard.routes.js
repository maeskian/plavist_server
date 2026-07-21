// Super-admin dashboard routes.

import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import { getAdminDashboard } from "./Dashboard.controllers.js";

const router = Router();

router.get(
  "/admin",
  verifyToken,
  verifyRole("super-admin"),
  getAdminDashboard,
);

export default router;
