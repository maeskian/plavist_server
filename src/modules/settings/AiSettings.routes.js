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

//Get AI settings for the company (returns defaults if not set yet)
router.get("/", verifyToken, verifyRole("admin"), getAiSettings);

//Update my company's AI settings (upsert)
router.put(
  "/",
  verifyToken,
  verifyRole("super-admin", "admin"),
  upsertAiSettings,
);

//Delete AI settings (revert to defaults)
router.delete(
  "/",
  verifyToken,
  verifyRole("super-admin", "admin"),
  deleteAiSettings,
);

export default router;
