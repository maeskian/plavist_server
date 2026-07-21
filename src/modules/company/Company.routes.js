// Company CRUD and listing routes.

import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import upload, {
  s3UploadMiddleware,
} from "../../middlewares/upload.middleware.js";
import {
  getAllCompanies,
  getMyCompany,
  createCompany,
  updateCompany,
  deleteCompany,
  getCompanyById,
} from "./Company.controllers.js";

const router = Router();

router.get("/", getAllCompanies);
router.get("/my", verifyToken, verifyRole("admin"), getMyCompany);
router.post(
  "/",
  verifyToken,
  verifyRole("admin"),
  upload.single("logo"),
  s3UploadMiddleware("logos"),
  createCompany,
);
router.get("/:id", getCompanyById);
router.put("/:id", verifyToken, verifyRole("admin"), updateCompany);
router.delete("/:id", verifyToken, verifyRole("admin"), deleteCompany);

export default router;
