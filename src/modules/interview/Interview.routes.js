import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  getAllInterviews,
  getMyInterviews,
  getInterviewDetailsByToken,
  handleInterviewConversation,
  endInterview,
  generateTTSAudio,
} from "./Interview.controllers.js";

const router = Router();

//Get my Interviews (must be before any /:param routes)
router.get("/my", verifyToken, getMyInterviews);

//Get all Interviews
router.get(
  "/",
  verifyToken,
  verifyRole("super-admin", "admin"),
  getAllInterviews,
);

//Get interview details for a candidate-facing token (no JWT needed)
router.get("/:token", getInterviewDetailsByToken);

//Single interview endpoint — start, converse, or resume (no JWT needed)
router.post("/conversation/:token", handleInterviewConversation);

//End Interview manually (no JWT needed)
router.post("/end/:token", endInterview);

// Generate TTS audio for AI response via Murf.ai (no JWT needed, validated by interview token)
router.post("/tts/:token", generateTTSAudio);

export default router;
