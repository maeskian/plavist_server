import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import upload from "../../middlewares/upload.middleware.js";
import {
  getAllCompanies,
  getMyCompany,
  createCompany,
  updateCompany,
  deleteCompany,
  getCompanyById,
} from "./Company.controllers.js";

const router = Router();

//Get all Companies (public)
router.get("/", getAllCompanies);

//Get my Company
router.get(
  "/my",
  verifyToken,
  verifyRole("super-admin", "admin"),
  getMyCompany,
);

//Create a new Company (logo file upload)
router.post(
  "/",
  verifyToken,
  verifyRole("super-admin", "admin"),
  upload.single("logo"),
  createCompany,
);

//Get Company by ID (public)
router.get("/:id", getCompanyById);

//Update a Company by ID
router.put(
  "/:id",
  verifyToken,
  verifyRole("super-admin", "admin"),
  updateCompany,
);

//Delete a Company by ID
router.delete(
  "/:id",
  verifyToken,
  verifyRole("super-admin", "admin"),
  deleteCompany,
);

export default router;
