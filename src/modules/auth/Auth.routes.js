// Auth API routes (register, login, OTP, password reset).

import { Router } from "express";
import verifyToken from "../../middlewares/verifyToken.middleware.js";
import {
  register,
  login,
  logout,
  verifyEmail,
  forgotPassword,
  resetPassword,
  resendOtp,
} from "./Auth.controllers.js";
import { strictLimiter } from "../../config/rateLimit.config.js";

const router = Router();

router.use(strictLimiter);

router.post("/register", register);
router.post("/login", login);
router.post("/logout", verifyToken, logout);
router.post("/verify-email", verifyEmail);
router.post("/resend-otp", resendOtp);
router.post("/forgot-password", forgotPassword);
router.post("/reset-password", resetPassword);

export default router;
