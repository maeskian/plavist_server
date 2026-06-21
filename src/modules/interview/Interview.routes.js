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
} from "./Interview.controllers.js";

const router = Router();

//Super admin routes for getting interview stats
router.get(
  "/stats/super-admin",
  verifyToken,
  verifyRole("super-admin"),
  getInterviewStatsAdmin,
);

router.get("/all", verifyToken, verifyRole("super-admin"), getAllInterviews);

router.get("/stats", verifyToken, verifyRole("admin"), getInterviewStats);

router.get("/company", verifyToken, verifyRole("admin"), getCompanyInterviews);

router.get("/", verifyToken, verifyRole("admin"), getAllInterviews);

router.get(
  "/detail/:interviewId",
  verifyToken,
  verifyRole("admin", "candidate", "super-admin"),
  getInterviewById,
);

router.post(
  "/skill/start",
  verifyToken,
  verifyRole("candidate"),
  requireGeneralPassed,
  startSkillInterview,
);

router.post(
  "/general/start",
  verifyToken,
  verifyRole("candidate"),
  startGeneralInterview,
);

router.get(
  "/:token",
  verifyToken,
  verifyRole("candidate"),
  getInterviewDetailsByToken,
);

router.post(
  "/conversation/:token",
  verifyToken,
  verifyRole("candidate"),
  handleInterviewConversation,
);

router.post("/end/:token", verifyToken, verifyRole("candidate"), endInterview);

// TTS requires auth so interview tokens cannot be abused for Vertex quota.
router.post(
  "/tts/:token",
  verifyToken,
  verifyRole("candidate"),
  generateTTSAudio,
);

export default router;
