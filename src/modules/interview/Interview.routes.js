import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  getAllInterviews,
  endInterview,
  generateTTSAudio,
  getCompanyInterviews,
  getInterviewStats,
  getInterviewStatsAdmin,
  getInterviewById,
  getInterviewTranscript,
  uploadInterviewVideo,
  runCode,
  submitCode,
} from "./Interview.controllers.js";
import { videoUpload } from "../../middlewares/upload.middleware.js";
import { getInterviewDetailsByToken } from "../NewInterview/NewInterview.controller.js";

const router = Router();

//Super admin routes for getting interview stats
router.get(
  "/stats/super-admin",
  verifyToken,
  verifyRole("super-admin"),
  getInterviewStatsAdmin,
);

//Super Admin Routes for getting all interview
router.get("/", verifyToken, verifyRole("super-admin"), getAllInterviews);

//Super admin route for getting all interviews
router.get("/all", verifyToken, verifyRole("super-admin"), getAllInterviews);

//Get Interview Stats for Admin for his company profiles
router.get("/stats", verifyToken, verifyRole("admin"), getInterviewStats);

//Get all Interview for the company of a person
router.get("/company", verifyToken, verifyRole("admin"), getCompanyInterviews);

// Get interview transcript from InterviewSession (must be before /:token)
router.get(
  "/detail/:interviewId/transcript",
  verifyToken,
  verifyRole("admin", "candidate", "super-admin"),
  getInterviewTranscript,
);

//Get All Interview by ID TODO: Make sure you make this secure
router.get(
  "/detail/:interviewId",
  verifyToken,
  verifyRole("admin", "candidate", "super-admin"),
  getInterviewById,
);

// Live interview context (NewInterview) — candidate token
router.get(
  "/:token",
  verifyToken,
  verifyRole("candidate"),
  getInterviewDetailsByToken,
);

router.post(
  "/upload/video/:token",
  verifyToken,
  verifyRole("candidate"),
  videoUpload.single("video"),
  uploadInterviewVideo,
);

router.post("/end/:token", verifyToken, verifyRole("candidate"), endInterview);

// TTS requires auth so interview tokens cannot be abused for Vertex quota.
router.post(
  "/tts/:token",
  verifyToken,
  verifyRole("candidate"),
  generateTTSAudio,
);

// Kept as 410 stubs — DSA code exec comes later; live flow uses Gemini tools
router.post("/code/run/:token", verifyToken, verifyRole("candidate"), runCode);
router.post(
  "/code/submit/:token",
  verifyToken,
  verifyRole("candidate"),
  submitCode,
);

export default router;
