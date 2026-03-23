import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import verifyRole from "../../middlewares/verifyRole.middleware.js";
import {
  getAllUsers,
  getUserById,
  getUserProfile,
  updateUser,
  deleteUser,
} from "./User.controllers.js";

const router = Router();

//Get User Profile Route (must be before /:id)
router.get("/me", verifyToken, getUserProfile);

//Get all User Route
router.get("/", verifyToken, verifyRole("super-admin"), getAllUsers);

//Get User by ID Route
router.get(
  "/:id",
  verifyToken,
  verifyRole("super-admin", "admin"),
  getUserById,
);

//Update User Route
router.put("/:id", verifyToken, verifyRole("super-admin"), updateUser);

//Delete User Route
router.delete("/:id", verifyToken, verifyRole("super-admin"), deleteUser);

export default router;
