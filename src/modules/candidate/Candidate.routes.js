import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import upload, {
  s3UploadMiddleware,
} from "../../middlewares/upload.middleware.js";
import {
  createCandidate,
  updateCandidateProfile,
  updateSocialLinks,
  updateWorkExperience,
  updateEducation,
  updateResume,
  upsertJobPreference,
  getMyProfile,
  getCandidateById,
  getAllCandidates,
  toggleCandidateStatus,
  deleteMyProfile,
  searchColleges,
  parseResumeForProfile,
  applyParsedProfile,
} from "./Candidate.controllers.js";
import {
  listCandidateInterviews,
  getCandidateInterviewDetail,
  getCandidateMentorAnalysis,
} from "./CandidateInterview.controllers.js";

const router = Router();

// Candidate interview history & mentor analysis
router.get(
  "/interviews",
  verifyToken,
  verifyRole("candidate"),
  listCandidateInterviews,
);
router.get(
  "/interviews/:id",
  verifyToken,
  verifyRole("candidate"),
  getCandidateInterviewDetail,
);
router.get(
  "/interviews/:id/mentor-analysis",
  verifyToken,
  verifyRole("candidate"),
  getCandidateMentorAnalysis,
);

// Candidate self routes
router.post("/create", verifyToken, createCandidate);
router.get("/me", verifyToken, getMyProfile);
router.patch("/profile", verifyToken, updateCandidateProfile);
router.patch("/social", verifyToken, updateSocialLinks);
router.patch("/work-experience", verifyToken, updateWorkExperience);
router.patch("/education", verifyToken, updateEducation);
router.post(
  "/resume",
  verifyToken,
  upload.single("resume"),
  s3UploadMiddleware("resumes"),
  updateResume,
);
router.post(
  "/resume/parse",
  verifyToken,
  upload.single("resume"),
  s3UploadMiddleware("resumes"),
  parseResumeForProfile,
);
router.post("/resume/apply", verifyToken, applyParsedProfile);
router.get("/colleges/search", verifyToken, searchColleges);
router.post("/job-preference", verifyToken, upsertJobPreference);
router.delete("/me", verifyToken, deleteMyProfile);

// Admin routes
router.get(
  "/",
  verifyToken,
  verifyRole("super-admin", "admin"),
  getAllCandidates,
);
router.get(
  "/:id",
  verifyToken,
  verifyRole("super-admin", "admin"),
  getCandidateById,
);
router.patch(
  "/status/:id",
  verifyToken,
  verifyRole("super-admin"),
  toggleCandidateStatus,
);

export default router;
