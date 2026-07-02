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

//Register Route
router.post("/register", register);

//Login Route
router.post("/login", login);

//Logout Route
router.post("/logout", verifyToken, logout);

//EmailVerification Route
router.post("/verify-email", verifyEmail);

//Resend OTP Route
router.post("/resend-otp", resendOtp);

//Forgot Password Route
router.post("/forgot-password", forgotPassword);

//Reset Password Route
router.post("/reset-password", resetPassword);

export default router;
