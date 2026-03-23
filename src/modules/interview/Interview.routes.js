import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  getAllInterviews,
  getMyInterviews,
  startInterview,
  submitAnswer,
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

//Start an Interview (candidate uses interview token, no JWT needed)
router.get("/start/:token", startInterview);

//Submit an Answer (candidate uses interview token, no JWT needed)
router.post("/submit/:token", submitAnswer);

export default router;
