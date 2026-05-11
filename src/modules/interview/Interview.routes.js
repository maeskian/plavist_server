import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  getAllInterviews,
  getInterviewDetailsByToken,
  handleInterviewConversation,
  endInterview,
  generateTTSAudio,
  getCompanyInterviews,
  getInterviewStats,
  getInterviewStatsAdmin,
  getInterviewById,
} from "./Interview.controllers.js";

const router = Router();

// Interview Stats - Admin (company-scoped)
router.get("/stats", verifyToken, verifyRole("admin"), getInterviewStats);

// Interview Stats - Super Admin (platform-wide)
router.get(
  "/stats/admin",
  verifyToken,
  verifyRole("super-admin"),
  getInterviewStatsAdmin,
);

//Get company Interviews (must be before any /:param routes)
router.get("/company", verifyToken, getCompanyInterviews);

//Get all Interviews
router.get(
  "/",
  verifyToken,
  verifyRole("super-admin", "admin"),
  getAllInterviews,
);

// Get interview detail by ID (admin, company-scoped)
router.get(
  "/detail/:interviewId",
  verifyToken,
  verifyRole("admin", "candidate", "super-admin"),
  getInterviewById,
);

//Get interview details for a candidate-facing token (no JWT needed)
router.get(
  "/:token",
  verifyToken,
  verifyRole("candidate"),
  getInterviewDetailsByToken,
);

//Single interview endpoint — start, converse, or resume (no JWT needed)
router.post(
  "/conversation/:token",
  verifyToken,
  verifyRole("candidate"),
  handleInterviewConversation,
);

//End Interview manually (no JWT needed)
router.post("/end/:token", verifyToken, verifyRole("candidate"), endInterview);

// Generate TTS audio for AI response via Groq (no JWT needed, validated by interview token)
router.post("/tts/:token", generateTTSAudio);

export default router;
