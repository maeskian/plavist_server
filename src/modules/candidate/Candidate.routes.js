import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  createCandidate,
  getAllCandidates,
  getMyProfile,
  getCandidateById,
  updateCandidate,
  deleteMyProfile,
  toggleCandidateStatus,
  upsertJobPreference,
} from "./Candidate.controllers.js";

const router = Router();

//Get Candidates created own profile (must be before /:id)
router.get("/me", verifyToken, getMyProfile);

//Create Candidate Route
router.post("/create", verifyToken, createCandidate);

router.post("/job-preference", verifyToken, upsertJobPreference);

//Get Candidates Route
router.get(
  "/",
  verifyToken,
  verifyRole("super-admin", "admin"),
  getAllCandidates,
);

//Get Candidate Route
router.get(
  "/:id",
  verifyToken,
  verifyRole("super-admin", "admin"),
  getCandidateById,
);

//Update Candidate Route
router.put("/:id", verifyToken, updateCandidate);

// Delete my profile
router.delete("/me", verifyToken, deleteMyProfile);

// Toggle status (super admin)
router.patch(
  "/status/:id",
  verifyToken,
  verifyRole("super-admin"),
  toggleCandidateStatus,
);

export default router;
