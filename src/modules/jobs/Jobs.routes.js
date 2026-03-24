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
} from "./Jobs.controllers.js";

const router = Router();

//Get Jobs Route (public)
router.get("/", getJobs);

router.get(
  "/stats",
  verifyToken,
  verifyRole("super-admin", "admin"),
  jobsStats,
);

//Get Jobs created by me
router.get("/me", verifyToken, verifyRole("super-admin", "admin"), getMyJobs);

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
router.post(
  "/create/ai",
  verifyToken,
  verifyRole("super-admin", "admin"),
  createJobWithAI,
);

//Update Job Route
router.put("/:id", verifyToken, verifyRole("super-admin", "admin"), updateJob);

//Delete Job Route
router.delete(
  "/:id",
  verifyToken,
  verifyRole("super-admin", "admin"),
  deleteJob,
);

router.get(
  "/:id/stats",
  verifyToken,
  verifyRole("super-admin", "admin"),
  singleJobStat,
);

export default router;
