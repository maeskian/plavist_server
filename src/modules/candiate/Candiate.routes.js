import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  createCandidate,
  getCandidates,
  getMyCandidate,
  getCandidateById,
  updateCandidate,
  deleteCandidate,
} from "./Candiate.controllers.js";

const router = Router();

//Get Candidates created own profile (must be before /:id)
router.get("/me", verifyToken, getMyCandidate);

//Create Candidate Route
router.post("/create", verifyToken, createCandidate);

//Get Candidates Route
router.get("/", verifyToken, verifyRole("super-admin", "admin"), getCandidates);

//Get Candidate Route
router.get(
  "/:id",
  verifyToken,
  verifyRole("super-admin", "admin"),
  getCandidateById,
);

//Update Candidate Route
router.put("/:id", verifyToken, updateCandidate);

//Delete Candidate Route
router.delete("/:id", verifyToken, verifyRole("super-admin"), deleteCandidate);

export default router;
