import bcrypt from "bcryptjs";
import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
} from "../../utils/sendResponse.utils.js";
import { generateOtp as generateOTP } from "../../utils/generateOtp.utils.js";
import generateToken from "../../utils/generateToken.utils.js";
import User from "../../models/User.js";
import Otp from "../../models/Otp.js";
import { sendOtpEmail as _sendOtpEmail } from "../../services/mail.service.js";
import Candidate from "../../models/Candidate.js";
import { sanitizeUser } from "../../utils/sanitizeUser.utils.js";
import PreUser, { PREUSER_TTL_SECONDS } from "../../models/Pre-User.js";

const OTP_TTL_MS = PREUSER_TTL_SECONDS * 1000;

const sendOtpEmail = async (email, otp, name = "") => {
  try {
    await _sendOtpEmail(email, otp, name);
    console.log(`[Auth] OTP email sent to ${email}`);
  } catch (err) {
    console.error(
      `[Auth] ⚠️ Failed to send OTP email (non-critical): ${err.message}`,
    );
  }
};

//Controller for user registration
const register = async (req, res) => {
  try {
    const { name, email, password, role = "candidate" } = req.body;
    if (!name || !email || !password) {
      return sendValidationRes(
        res,
        null,
        "Name, email, and password are required",
      );
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return sendErrorRes(res, 400, null, "User already exists! Login now");
    }

    const hasedPassword = await bcrypt.hash(password, 10);

    // Clear any previous unverified signup for this email+role
    await PreUser.deleteOne({ email, role });
    await Otp.deleteMany({ email });

    const newUser = new PreUser({ name, email, password: hasedPassword, role });
    await newUser.save();

    const otp = generateOTP();

    const newOtp = new Otp({
      email,
      otp,
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
    });
    await newOtp.save();

    // Send OTP immediately — do not block on Redis/BullMQ (often unavailable on single-node EC2).
    await sendOtpEmail(email, otp, name);

    const token = generateToken({ id: newUser._id, role: newUser.role });

    // OTP is emailed only — never return it in the API (production security).
    sendSuccessRes(res, 201, "User registered successfully", {
      user: sanitizeUser(newUser),
      token,
    });
  } catch (error) {
    console.error("Error in register controller:", error);
    sendErrorRes(res, 500, error, "Failed to register user");
  }
};

//Controller for email verification
const verifyEmail = async (req, res) => {
  try {
    const { email, otp, role } = req.body;
    if (!email || !otp || !role) {
      return sendValidationRes(res, null, "Email and OTP are required");
    }

    const existingOtp = await Otp.findOne({ email, otp });
    if (!existingOtp) {
      return sendErrorRes(res, 400, null, "Invalid OTP");
    }

    if (existingOtp.expiresAt < new Date()) {
      return sendErrorRes(res, 400, null, "OTP has expired");
    }

    const preUser = await PreUser.findOneAndUpdate(
      { email, role },
      { isEmailVerified: true },
      { new: true },
    );

    //Now this pre-user is ready to be converted to a full user.
    const newUser = await User.create({
      name: preUser.name,
      email: preUser.email,
      password: preUser.password,
      role: preUser.role,
      isEmailVerified: true,
    });

    if (newUser.role === "candidate") {
      await Candidate.create({
        userId: newUser._id,
        contactEmail: newUser.email,
        profileStatus: "PROFILE_INCOMPLETE",
      });
    }

    await Otp.deleteMany({ email });
    await PreUser.deleteOne({ email, role });
    sendSuccessRes(res, 200, "Email verified successfully, Login Now");
  } catch (error) {
    console.error("Error in verifyEmail controller:", error);
    sendErrorRes(res, 500, error, "Failed to verify email");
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
      return sendErrorRes(
        res,
        400,
        null,
        "User with this email does not exist",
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
    sendSuccessRes(res, 200, "User logged in successfully", {
      user: sanitizeUser(user),
      token,
    });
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
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    });
    await newOtp.save();

    await sendOtpEmail(email, otp, user?.name || "");

    sendSuccessRes(res, 200, "Password reset OTP sent to your email");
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
    const { email, role } = req.body;
    if (!email) {
      return sendValidationRes(res, null, "Email is required");
    }

    const user = await PreUser.findOne({ email, role });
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
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
    });
    await newOtp.save();

    // Send OTP via email
    await sendOtpEmail(email, otp, user.name);

    sendSuccessRes(res, 200, "OTP sent successfully to your email");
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
