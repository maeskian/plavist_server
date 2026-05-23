import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import upload, {
  s3UploadMiddleware,
} from "../../middlewares/upload.middleware.js";
import { requireTalentPoolReady } from "../../middlewares/candidateGates.middleware.js";
import {
  trackApplicationView,
  requireAiJobInterviews,
} from "../../middlewares/subscription.middleware.js";

import {
  getAllApplications,
  getJobApplications,
  getSingleApplication,
  updateApplicationStatus,
  deleteApplication,
  shortlistApplication,
  getAllCompanyApplications,
  getApplicationStats,
  getApplicationStatsAdmin,
  applyToJob,
  getApplicationReport,
  getMyApplications,
  retryResumeAnalysis,
} from "./Application.controllers.js";

const router = Router();

router.post(
  "/apply",
  verifyToken,
  verifyRole("candidate"),
  requireTalentPoolReady,
  upload.single("resume"),
  s3UploadMiddleware("applications"),
  applyToJob,
);

router.get(
  "/me",
  verifyToken,
  verifyRole("candidate"),
  requireTalentPoolReady,
  getMyApplications,
);

router.get(
  "/:applicationId/report",
  verifyToken,
  verifyRole("candidate", "admin", "super-admin"),
  getApplicationReport,
);

router.get("/stats", verifyToken, verifyRole("admin"), getApplicationStats);

router.get(
  "/stats/admin",
  verifyToken,
  verifyRole("super-admin"),
  getApplicationStatsAdmin,
);

router.get("/", verifyToken, verifyRole("super-admin"), getAllApplications);

router.get(
  "/company",
  verifyToken,
  verifyRole("admin"),
  trackApplicationView,
  getAllCompanyApplications,
);

router.get(
  "/job/:jobId",
  verifyToken,
  verifyRole("super-admin", "admin"),
  trackApplicationView,
  getJobApplications,
);

router.get(
  "/:applicationId",
  verifyToken,
  verifyRole("super-admin", "admin"),
  trackApplicationView,
  getSingleApplication,
);

router.post(
  "/:applicationId/retry-resume-analysis",
  verifyToken,
  verifyRole("super-admin", "admin"),
  retryResumeAnalysis,
);

router.put(
  "/:applicationId/status",
  verifyToken,
  verifyRole("super-admin", "admin"),
  updateApplicationStatus,
);

router.delete(
  "/:applicationId",
  verifyToken,
  verifyRole("super-admin", "admin"),
  deleteApplication,
);

router.put(
  "/:applicationId/shortlist",
  verifyToken,
  verifyRole("super-admin", "admin"),
  requireAiJobInterviews,
  shortlistApplication,
);

export default router;
