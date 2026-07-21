// User profile and super-admin user management routes.

import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  getAllUsers,
  getUserById,
  getAllUsersWithStats,
  getUserProfile,
  updateMyProfile,
  deleteMyAccount,
  updateUser,
  deleteUser,
} from "./User.controllers.js";

const router = Router();

router.get("/me", verifyToken, getUserProfile);
router.put("/me", verifyToken, updateMyProfile);
router.delete("/me", verifyToken, deleteMyAccount);

router.get("/", verifyToken, verifyRole("super-admin"), getAllUsers);
router.get(
  "/with-stats",
  verifyToken,
  verifyRole("super-admin"),
  getAllUsersWithStats,
);
router.get("/:id", verifyToken, verifyRole("super-admin"), getUserById);
router.put("/:id", verifyToken, verifyRole("super-admin"), updateUser);
router.delete("/:id", verifyToken, verifyRole("super-admin"), deleteUser);

export default router;
