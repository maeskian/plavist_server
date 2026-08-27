// Mounts all API module routers under /auth, /jobs, /candidates, etc.
import express from "express";
import authRoutes from "../modules/auth/Auth.routes.js";
import userRoutes from "../modules/users/User.routes.js";
import interviewRoutes from "../modules/interview/Interview.routes.js";
import jobsRoutes from "../modules/jobs/Jobs.routes.js";
import applicationRoutes from "../modules/application/Application.routes.js";
import companyRoutes from "../modules/company/Company.routes.js";
import aiSettingsRoutes from "../modules/settings/AiSettings.routes.js";
import skillsRoutes from "../modules/extra/skill.routes.js";
import candidateRoutes from "../modules/candidate/Candidate.routes.js";
import subscriptionRoutes from "../modules/subscription/Subscription.routes.js";
import paymentsRoutes from "../modules/payments/Payments.routes.js";
import storageRoutes from "../modules/storage/Storage.routes.js";
import dashboardRoutes from "../modules/dashboard/Dashboard.routes.js";
import feedbackRoutes from "../modules/feedback/Feedback.routes.js";
import pipelineRoutes from "../modules/pipelines/Pipeline.routes.js";
import interviewsRoutes from "../modules/interviews/Interviews.routes.js";
import waitlistRoutes from "../modules/waitlist/Waitlist.routes.js";

const router = express.Router();

router.use("/auth", authRoutes);
router.use("/users", userRoutes);
router.use("/candidates", candidateRoutes);
router.use("/interview", interviewRoutes);
router.use("/interviews", interviewsRoutes);
router.use("/pipelines", pipelineRoutes);
router.use("/jobs", jobsRoutes);
router.use("/application", applicationRoutes);
router.use("/company", companyRoutes);
router.use("/ai-settings", aiSettingsRoutes);
router.use("/skills", skillsRoutes);
router.use("/subscriptions", subscriptionRoutes);
router.use("/payments", paymentsRoutes);
router.use("/storage", storageRoutes);
router.use("/dashboard", dashboardRoutes);
router.use("/feedback", feedbackRoutes);
router.use("/waitlist", waitlistRoutes);

export default router;
