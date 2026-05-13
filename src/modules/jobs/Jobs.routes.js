import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  createJob,
  createJobWithAI,
  getMyJobs,
  getJobs,
  getJobById,
  updateJob,
  deleteJob,
  jobsStats,
  singleJobStat,
  getAllJobsAdmin,
  jobsStatsAdmin,
} from "./Jobs.controllers.js";

const router = Router();

//Get Jobs Route (public)
router.get("/", getJobs);

// Job Stats - Admin (company-scoped)
router.get(
  "/stats",
  verifyToken,
  verifyRole("super-admin", "admin"),
  jobsStats,
);

// Job Stats - Super Admin (platform-wide)
router.get(
  "/stats/admin",
  verifyToken,
  verifyRole("super-admin"),
  jobsStatsAdmin,
);

// Super Admin: Get ALL jobs across all companies
router.get("/all", verifyToken, verifyRole("super-admin"), getAllJobsAdmin);

//Get Jobs for my Company Route
router.get("/me", verifyToken, verifyRole("admin"), getMyJobs);

//Get Job by ID Route (public)
router.get("/:id", getJobById);

//Create Job manually Route
router.post(
  "/create",
  verifyToken,
  verifyRole("super-admin", "admin"),
  createJob,
);

//Create Job with AI Route
router.post("/create/ai", verifyToken, verifyRole("admin"), createJobWithAI);

//Update Job Route
router.put("/:id", verifyToken, verifyRole("admin"), updateJob);

//Delete Job Route
router.delete("/:id", verifyToken, verifyRole("admin"), deleteJob);

router.get(
  "/:id/stats",
  verifyToken,
  verifyRole("super-admin", "admin"),
  singleJobStat,
);

export default router;
