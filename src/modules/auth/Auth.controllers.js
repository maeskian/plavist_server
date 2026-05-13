import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
} from "../../utils/sendResponse.utils.js";
import { generateOtp as generateOTP } from "../../utils/generateOtp.utils.js";
import generateToken from "../../utils/generateToken.utils.js";
import User from "../../models/User.js";
import Otp from "../../models/Otp.js";
import Config from "../../models/Config.js";
import { sendOtpEmail as _sendOtpEmail } from "../../services/mail.service.js";
import Candidate from "../../models/Candidate.js";

// Returns true when the waitlist gate is active (defaults to true if key missing)
const isWaitlistActive = async () => {
  const doc = await Config.findOne({ key: "waitlist_active" });
  return doc ? doc.value : true;
};

dotenv.config();

const sendOtpEmail = async (email, otp, name = "") => {
  try {
    await _sendOtpEmail(email, otp, name);
    console.log(`[Auth] ✅ OTP email sent to ${email}`);
  } catch (err) {
    console.error(
      `[Auth] ⚠️ Failed to send OTP email (non-critical): ${err.message}`,
    );
  }
};

//Controller for user registration
const register = async (req, res) => {
  try {
    if (await isWaitlistActive()) {
      return sendErrorRes(
        res,
        403,
        null,
        "Registration is currently closed. We are in waitlist mode — sign up at /api/waitlist/join to get early access.",
      );
    }

    const { name, email, password, role = "admin" } = req.body;
    if (!name || !email || !password) {
      return sendValidationRes(
        res,
        null,
        "Name, email, and password are required",
      );
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return sendErrorRes(res, 400, null, "User already exists");
    }

    const hasedPassword = await bcrypt.hash(password, 10);

    const newUser = new User({ name, email, password: hasedPassword, role });

    if (role === "candidate") {
      const newCandidate = new Candidate({
        userId: newUser._id,
        contactEmail: email,
      });
      await newCandidate.save();
    }

    await newUser.save();

    const otp = generateOTP();

    const newOtp = new Otp({
      email,
      otp,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    await newOtp.save();

    // Send OTP via email (non-blocking)
    await sendOtpEmail(email, otp, name);

    const token = generateToken({ id: newUser._id, role: newUser.role });

    sendSuccessRes(res, 201, "User registered successfully", {
      user: newUser,
      token,
      otp,
    });
  } catch (error) {
    console.error("Error in register controller:", error);
    sendErrorRes(res, 500, error, "Failed to register user");
  }
};

//Controller for user login
const login = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return sendValidationRes(res, null, "Email and password are required");
    }

    const user = await User.findOne({ email });
    if (!user) {
      return sendErrorRes(res, 400, null, "Invalid email or password");
    }

    // Waitlist gate — super-admin can always log in to manage settings
    if (user.role !== "super-admin" && (await isWaitlistActive())) {
      return sendErrorRes(
        res,
        403,
        null,
        "Login is currently closed. We are in waitlist mode — sign up at /api/waitlist/join to get early access.",
      );
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return sendErrorRes(res, 400, null, "Invalid email or password");
    }

    const token = generateToken({
      id: user._id,
      role: user.role,
      isEmailVerified: user.isEmailVerified,
    });
    sendSuccessRes(res, 200, "User logged in successfully", { user, token });
  } catch (error) {
    console.error("Error in login controller:", error);
    sendErrorRes(res, 500, error, "Failed to login user");
  }
};

//Controller for user logout
const logout = async (req, res) => {
  try {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) {
      return sendValidationRes(res, null, "Authorization token is required");
    }

    sendSuccessRes(res, 200, "User logged out successfully");
  } catch (error) {
    console.error("Error in logout controller:", error);
    sendErrorRes(res, 500, error, "Failed to logout user");
  }
};

//Controller for email verification
const verifyEmail = async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) {
      return sendValidationRes(res, null, "Email and OTP are required");
    }

    const existingOtp = await Otp.findOne({ email, otp });
    if (!existingOtp) {
      return sendErrorRes(res, 400, null, "Invalid OTP");
    }

    if (existingOtp.expiresAt < new Date()) {
      return sendErrorRes(res, 400, null, "OTP has expired");
    }

    await User.findOneAndUpdate({ email }, { isEmailVerified: true });
    await Otp.deleteMany({ email });
    sendSuccessRes(res, 200, "Email verified successfully");
  } catch (error) {
    console.error("Error in verifyEmail controller:", error);
    sendErrorRes(res, 500, error, "Failed to verify email");
  }
};

//Controller for forgot password
const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return sendValidationRes(res, null, "Email is required");
    }

    const user = await User.findOne({ email });
    if (!user) {
      return sendErrorRes(
        res,
        400,
        null,
        "User with this email does not exist",
      );
    }

    const otp = generateOTP();

    const newOtp = new Otp({
      email,
      otp,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    await newOtp.save();

    // Send OTP via email
    await sendOtpEmail(email, otp);

    sendSuccessRes(res, 200, "Password reset link sent successfully", { otp });
  } catch (error) {
    console.error("Error in forgotPassword controller:", error);
    sendErrorRes(res, 500, error, "Failed to send password reset link");
  }
};

//Controller for reset password
const resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    if (!email || !otp || !newPassword) {
      return sendValidationRes(
        res,
        null,
        "Email, OTP, and new password are required",
      );
    }

    const existingOtp = await Otp.findOne({ email, otp });
    if (!existingOtp) {
      return sendErrorRes(res, 400, null, "Invalid OTP");
    }

    if (existingOtp.expiresAt < new Date()) {
      return sendErrorRes(res, 400, null, "OTP has expired");
    }

    const hasedPassword = await bcrypt.hash(newPassword, 10);
    await User.findOneAndUpdate({ email }, { password: hasedPassword });
    await Otp.deleteMany({ email });
    sendSuccessRes(res, 200, "Password reset successfully");
  } catch (error) {
    console.error("Error in resetPassword controller:", error);
    sendErrorRes(res, 500, error, "Failed to reset password");
  }
};

//Controller for resending OTP
const resendOtp = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return sendValidationRes(res, null, "Email is required");
    }

    const user = await User.findOne({ email });
    if (!user) {
      return sendErrorRes(
        res,
        400,
        null,
        "User with this email does not exist",
      );
    }

    // Delete any existing OTPs for this email
    await Otp.deleteMany({ email });

    const otp = generateOTP();

    const newOtp = new Otp({
      email,
      otp,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    await newOtp.save();

    // Send OTP via email
    await sendOtpEmail(email, otp, user.name);

    sendSuccessRes(res, 200, "OTP sent successfully", { otp });
  } catch (error) {
    console.error("Error in resendOtp controller:", error);
    sendErrorRes(res, 500, error, "Failed to resend OTP");
  }
};

export {
  register,
  login,
  logout,
  verifyEmail,
  forgotPassword,
  resetPassword,
  resendOtp,
};
