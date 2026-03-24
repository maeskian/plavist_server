import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  getAllInterviews,
  getMyInterviews,
  startInterview,
  handleInterviewConversation,
  endInterview,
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

//Start an Interview — AI greeting + first question (no JWT needed)
router.get("/start/:token", startInterview);

//Candidate sends an answer — AI evaluates and responds (no JWT needed)
router.post("/conversation/:token", handleInterviewConversation);

//End Interview manually (no JWT needed)
router.post("/end/:token", endInterview);

export default router;
