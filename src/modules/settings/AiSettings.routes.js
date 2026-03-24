import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  getAiSettings,
  upsertAiSettings,
  deleteAiSettings,
} from "./AiSettings.controllers.js";

const router = Router();

// All routes require admin
router.get("/", verifyToken, verifyRole("super-admin", "admin"), getAiSettings);

router.put(
  "/",
  verifyToken,
  verifyRole("super-admin", "admin"),
  upsertAiSettings,
);

router.delete(
  "/",
  verifyToken,
  verifyRole("super-admin", "admin"),
  deleteAiSettings,
);

export default router;
