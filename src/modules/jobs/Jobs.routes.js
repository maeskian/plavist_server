// Job HTTP routes.
import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import { requireProfileReady } from "../../middlewares/candidateGates.middleware.js";
import {
  createJob,
  createJobWithAI,
  getMyJobs,
  getJobs,
  getJobById,
  updateJob,
  deleteJob,
  jobsStats,
  jobsStatsAdmin,
  getAllJobsAdmin,
  singleJobStat,
} from "./Jobs.controllers.js";
import { generatePipeline } from "../pipelines/PipelineGenerate.controller.js";
import { getPipeline } from "../pipelines/PipelineEdit.controller.js";

const router = Router();

const optionalAuth = (req, res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return next();
  return verifyToken(req, res, next);
};

const getJobsWithCandidateGate = (req, res, next) => {
  if (req.user?.role === "candidate") {
    return requireProfileReady(req, res, () => getJobs(req, res));
  }
  return getJobs(req, res);
};

router.get("/", optionalAuth, getJobsWithCandidateGate);

router.get("/stats", verifyToken, verifyRole("admin"), jobsStats);

router.get(
  "/stats/admin",
  verifyToken,
  verifyRole("super-admin"),
  jobsStatsAdmin,
);

router.get("/all", verifyToken, verifyRole("super-admin"), getAllJobsAdmin);

router.get("/me", verifyToken, verifyRole("admin"), getMyJobs);

router.get("/:id", getJobById);

router.post("/create", verifyToken, verifyRole("admin"), createJob);

router.post("/create/ai", verifyToken, verifyRole("admin"), createJobWithAI);
router.post("/generate/ai", verifyToken, verifyRole("admin"), createJobWithAI);

router.put("/:id", verifyToken, verifyRole("admin"), updateJob);

router.delete("/:id", verifyToken, verifyRole("admin"), deleteJob);

router.get("/:id/stats", verifyToken, verifyRole("admin"), singleJobStat);

router.post(
  "/:jobId/pipeline/generate",
  verifyToken,
  verifyRole("admin"),
  generatePipeline,
);
router.get(
  "/:jobId/pipeline",
  verifyToken,
  verifyRole("admin"),
  getPipeline,
);

export default router;
