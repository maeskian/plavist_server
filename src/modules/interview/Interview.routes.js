// Interview HTTP routes (admin, candidate, super-admin).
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
} from "./Interview.controllers.js";
import { videoUpload } from "../../middlewares/upload.middleware.js";
import { getInterviewDetailsByToken } from "../NewInterview/NewInterview.controller.js";

const router = Router();

router.get(
  "/stats/super-admin",
  verifyToken,
  verifyRole("super-admin"),
  getInterviewStatsAdmin,
);

router.get("/", verifyToken, verifyRole("super-admin"), getAllInterviews);

router.get("/all", verifyToken, verifyRole("super-admin"), getAllInterviews);

router.get("/stats", verifyToken, verifyRole("admin"), getInterviewStats);

router.get("/company", verifyToken, verifyRole("admin"), getCompanyInterviews);

router.get(
  "/detail/:interviewId/transcript",
  verifyToken,
  verifyRole("admin", "candidate", "super-admin"),
  getInterviewTranscript,
);

router.get(
  "/detail/:interviewId",
  verifyToken,
  verifyRole("admin", "candidate", "super-admin"),
  getInterviewById,
);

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

router.post(
  "/tts/:token",
  verifyToken,
  verifyRole("candidate"),
  generateTTSAudio,
);

export default router;
