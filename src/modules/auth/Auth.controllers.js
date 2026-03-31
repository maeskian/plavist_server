import bcrypt from "bcryptjs";
import nodemailer from "nodemailer";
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

// Returns true when the waitlist gate is active (defaults to true if key missing)
const isWaitlistActive = async () => {
  const doc = await Config.findOne({ key: "waitlist_active" });
  return doc ? doc.value : true;
};

dotenv.config();

// Email configuration (same as Interview.controllers.js)
const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 465,
  secure: true,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASSWORD,
  },
});

const sendOtpEmail = async (email, otp, name = "") => {
  try {
    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: email,
      subject: "Your Plavist Verification Code",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #007bff;">🔐 Email Verification</h2>
          ${name ? `<p>Hi ${name},</p>` : "<p>Hi,</p>"}
          <p>Your verification code is:</p>
          <div style="text-align: center; margin: 30px 0;">
            <span style="display:inline-block;padding:15px 30px;background-color:#007bff;color:#fff;border-radius:5px;font-weight:bold;font-size:24px;letter-spacing:6px;">
              ${otp}
            </span>
          </div>
          <p style="color: #666; font-size: 14px;">
            This code will expire in 10 minutes. If you didn't request this, please ignore this email.
          </p>
        </div>
      `,
    });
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
    await newUser.save();

    const otp = generateOTP();

    const newOtp = new Otp({
      email,
      otp,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    await newOtp.save();

    // Send OTP via email (non-blocking)
    sendOtpEmail(email, otp, name);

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

    if (!user.isEmailVerified) {
      return sendErrorRes(
        res,
        400,
        null,
        "Please verify your email before logging in",
      );
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return sendErrorRes(res, 400, null, "Invalid email or password");
    }

    const token = generateToken({ id: user._id, role: user.role });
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
    sendOtpEmail(email, otp);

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
    sendOtpEmail(email, otp, user.name);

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
