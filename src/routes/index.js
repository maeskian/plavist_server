import express from "express";
import authRoutes from "../modules/auth/Auth.routes.js";
import userRoutes from "../modules/users/User.routes.js";
import interviewRoutes from "../modules/interview/Interview.routes.js";
import jobsRoutes from "../modules/jobs/Jobs.routes.js";
import questionRoutes from "../modules/question/Question.routes.js";
import applicationRoutes from "../modules/application/Application.routes.js";
import companyRoutes from "../modules/company/Company.routes.js";
import aiSettingsRoutes from "../modules/settings/AiSettings.routes.js";
import skillsRoutes from "../modules/extra/skill.routes.js";
import dashboardRoutes from "../modules/dashboard/Dashboard.routes.js";
import waitlistRoutes from "../modules/waitlist/Waitlist.routes.js";
import candidateRoutes from "../modules/candidate/Candidate.routes.js";

const router = express.Router();

router.use("/auth", authRoutes);
router.use("/users", userRoutes);
router.use("/candidates", candidateRoutes);
router.use("/interview", interviewRoutes);
router.use("/jobs", jobsRoutes);
router.use("/question", questionRoutes);
router.use("/application", applicationRoutes);
router.use("/company", companyRoutes);
router.use("/ai-settings", aiSettingsRoutes);
router.use("/skills", skillsRoutes);
router.use("/dashboard", dashboardRoutes);
router.use("/waitlist", waitlistRoutes);

export default router;
