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
} from "./Application.controllers.js";

const router = Router();

//Publicly Apply for a Job (resume file upload)
router.post("/apply", upload.single("resume"), publicApply);

//Get all Applications - Super Admin
router.get("/", verifyToken, verifyRole("super-admin"), getAllApplications);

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
