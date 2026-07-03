import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import { requireGeneralPassed } from "../../middlewares/candidateGates.middleware.js";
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
  startSkillInterview,
  startGeneralInterview,
  uploadInterviewVideo,
  runCode,
  submitCode,
} from "./Interview.controllers.js";
import upload, { videoUpload } from "../../middlewares/upload.middleware.js";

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

//Get All Interview by ID TODO: Make sure you make this secure
router.get(
  "/detail/:interviewId",
  verifyToken,
  verifyRole("admin", "candidate", "super-admin"),
  getInterviewById,
);

//This is for skill based Interview for starting
router.post(
  "/skill/start",
  verifyToken,
  verifyRole("candidate"),
  requireGeneralPassed,
  startSkillInterview,
);

//This is for general based interview just to start
router.post(
  "/general/start",
  verifyToken,
  verifyRole("candidate"),
  startGeneralInterview,
);

//This is for getting interview from token for candidate
router.get(
  "/:token",
  verifyToken,
  verifyRole("candidate"),
  getInterviewDetailsByToken,
);

//Main Controller for starting and handling Interview conversation
router.post(
  "/conversation/:token",
  verifyToken,
  verifyRole("candidate"),
  handleInterviewConversation,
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

// Code execution routes
router.post("/code/run/:token", verifyToken, verifyRole("candidate"), runCode);
router.post("/code/submit/:token", verifyToken, verifyRole("candidate"), submitCode);

export default router;
