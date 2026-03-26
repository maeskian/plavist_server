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

// ─── Authenticated user routes (own profile) ───
router.get("/me", verifyToken, getUserProfile);
router.put("/me", verifyToken, updateMyProfile);
router.delete("/me", verifyToken, deleteMyAccount);

// ─── Super Admin routes ───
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
