import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import upload from "../../middlewares/upload.middleware.js";

import {
  publicApply,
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
} from "./Application.controllers.js";

const router = Router();

//Publicly Apply for a Job (resume file upload)
router.post(
  "/apply",
  verifyToken,
  verifyRole("candidate"),
  upload.single("resume"),
  applyToJob,
);

//Application Stats - Admin (company-scoped)
router.get("/stats", verifyToken, verifyRole("admin"), getApplicationStats);

//Application Stats - Super Admin (platform-wide)
router.get(
  "/stats/admin",
  verifyToken,
  verifyRole("super-admin"),
  getApplicationStatsAdmin,
);

//Get all Applications - Super Admin
router.get("/", verifyToken, verifyRole("super-admin"), getAllApplications);

//Get All Applications for my Company - Admin
router.get(
  "/company",
  verifyToken,
  verifyRole("admin"),
  getAllCompanyApplications,
);

//Get all Applications for a Job - Super Admin, Admin
router.get(
  "/job/:jobId",
  verifyToken,
  verifyRole("super-admin", "admin"),
  getJobApplications,
);

//Get Single Application - Super Admin, Admin
router.get(
  "/:applicationId",
  verifyToken,
  verifyRole("super-admin", "admin"),
  getSingleApplication,
);

//Update Application Status - Super Admin, Admin
router.put(
  "/:applicationId/status",
  verifyToken,
  verifyRole("super-admin", "admin"),
  updateApplicationStatus,
);

//Delete an Application - Super Admin, Admin
router.delete(
  "/:applicationId",
  verifyToken,
  verifyRole("super-admin", "admin"),
  deleteApplication,
);

//Shortlist an Application - Super Admin, Admin
router.put(
  "/:applicationId/shortlist",
  verifyToken,
  verifyRole("super-admin", "admin"),
  shortlistApplication,
);

export default router;
