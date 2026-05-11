import mongoose from "mongoose";
import User from "../../models/User.js";
import Candidate from "../../models/Candidate.js";
import Company from "../../models/Company.js";
import Jobs from "../../models/Jobs.js";
import Application from "../../models/Application.js";
import Interview from "../../models/Interview.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";

// ─── Super Admin: Get all users with pagination, search & filter ───
const getAllUsers = async (req, res) => {
  try {
    let { page = 1, limit = 10, search, role } = req.query;
    page = parseInt(page);
    limit = parseInt(limit);
    const skip = (page - 1) * limit;

    const filter = {};
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
      ];
    }
    if (role) {
      filter.role = role;
    }

    const total = await User.countDocuments(filter);
    const users = await User.find(filter)
      .select("-password")
      .skip(skip)
      .limit(limit)
      .sort({ createdAt: -1 });

    const totalPages = Math.ceil(total / limit);
    const hasNextPage = page < totalPages;
    const hasPrevPage = page > 1;

    sendPaginatedResponse(
      res,
      users,
      { total, page, limit, totalPages, hasNextPage, hasPrevPage },
      "Users fetched successfully",
    );
  } catch (error) {
    console.error("Error in getAllUsers controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch users");
  }
};

// ─── Super Admin: Get a single user with company + stats ───
const getUserById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return sendValidationRes(res, null, "User ID is required");
    }

    const user = await User.findById(id).select("-password");
    if (!user) {
      return sendErrorRes(res, 404, null, "User not found");
    }

    let candidateProfile = null;
    if (user.role === "candidate") {
      candidateProfile = await Candidate.findOne({ userId: user._id });
    }

    // Fetch company & stats for admin users
    let company = null;
    let stats = null;
    if (user.role === "admin") {
      company = await Company.findOne({ createdBy: user._id });
      if (company) {
        const [jobCount, applicationCount, interviewCount] = await Promise.all([
          Jobs.countDocuments({ companyId: company._id }),
          Application.countDocuments({ companyId: company._id }),
          Interview.countDocuments({ companyId: company._id }),
        ]);
        stats = {
          jobsCreated: jobCount,
          totalApplications: applicationCount,
          totalInterviews: interviewCount,
        };
      }
    }

    sendSuccessRes(res, 200, "User fetched successfully", {
      user,
      candidateProfile,
      company,
      stats,
    });
  } catch (error) {
    console.error("Error in getUserById controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch user");
  }
};

// ─── Super Admin: Get all users with their company & stats in bulk ───
const getAllUsersWithStats = async (req, res) => {
  try {
    let { page = 1, limit = 10, search, role } = req.query;
    page = parseInt(page);
    limit = parseInt(limit);
    const skip = (page - 1) * limit;

    const filter = {};
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
      ];
    }
    if (role) filter.role = role;

    const total = await User.countDocuments(filter);
    const users = await User.find(filter)
      .select("-password")
      .skip(skip)
      .limit(limit)
      .sort({ createdAt: -1 })
      .lean();

    // Enrich each user with company and stats
    const enriched = await Promise.all(
      users.map(async (user) => {
        const entry = { ...user, company: null, stats: null };
        if (user.role === "admin") {
          const company = await Company.findOne({
            createdBy: user._id,
          }).lean();
          if (company) {
            const [jobCount, appCount, intCount] = await Promise.all([
              Jobs.countDocuments({ companyId: company._id }),
              Application.countDocuments({ companyId: company._id }),
              Interview.countDocuments({ companyId: company._id }),
            ]);
            entry.company = company;
            entry.stats = {
              jobsCreated: jobCount,
              totalApplications: appCount,
              totalInterviews: intCount,
            };
          }
        }
        return entry;
      }),
    );

    const totalPages = Math.ceil(total / limit);
    sendPaginatedResponse(
      res,
      enriched,
      {
        total,
        page,
        limit,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
      "Users with stats fetched successfully",
    );
  } catch (error) {
    console.error("Error in getAllUsersWithStats controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch users with stats");
  }
};

// ─── Any authenticated user: Get own profile ───
const getUserProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const user = await User.findById(userId).select("-password");
    if (!user) {
      return sendErrorRes(res, 404, null, "User not found");
    }

    let candidateProfile = null;
    if (user.role === "candidate") {
      candidateProfile = await Candidate.findOne({ userId: user._id });
    }

    let company = null;
    if (user.role === "admin") {
      company = await Company.findOne({ createdBy: user._id });
    }

    sendSuccessRes(res, 200, "User profile fetched successfully", {
      user,
      candidateProfile,
      company,
    });
  } catch (error) {
    console.error("Error in getUserProfile controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch user profile");
  }
};

// ─── Any authenticated user: Update own profile ───
const updateMyProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const { name, email, profileImage } = req.body;

    const updateData = {};
    if (name) updateData.name = name;
    if (email) updateData.email = email;
    if (profileImage) updateData.profileImage = profileImage;

    const updatedUser = await User.findByIdAndUpdate(userId, updateData, {
      new: true,
    }).select("-password");
    if (!updatedUser) {
      return sendErrorRes(res, 404, null, "User not found");
    }

    sendSuccessRes(res, 200, "Profile updated successfully", updatedUser);
  } catch (error) {
    console.error("Error in updateMyProfile controller:", error);
    sendErrorRes(res, 500, error, "Failed to update profile");
  }
};

// ─── Any authenticated user: Delete own account ───
const deleteMyAccount = async (req, res) => {
  try {
    const userId = req.user.id;
    const deletedUser = await User.findByIdAndDelete(userId);
    if (!deletedUser) {
      return sendErrorRes(res, 404, null, "User not found");
    }
    sendSuccessRes(res, 200, "Account deleted successfully");
  } catch (error) {
    console.error("Error in deleteMyAccount controller:", error);
    sendErrorRes(res, 500, error, "Failed to delete account");
  }
};

// ─── Super Admin: Update any user ───
const updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return sendValidationRes(res, null, "User ID is required");
    }

    const { name, email, role } = req.body;
    const updateData = {};
    if (name) updateData.name = name;
    if (email) updateData.email = email;
    if (role) updateData.role = role;

    const updatedUser = await User.findByIdAndUpdate(id, updateData, {
      new: true,
    }).select("-password");
    if (!updatedUser) {
      return sendErrorRes(res, 404, null, "User not found");
    }

    sendSuccessRes(res, 200, "User updated successfully", updatedUser);
  } catch (error) {
    console.error("Error in updateUser controller:", error);
    sendErrorRes(res, 500, error, "Failed to update user");
  }
};

// ─── Super Admin: Delete any user ───
const deleteUser = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return sendValidationRes(res, null, "User ID is required");
    }

    const deletedUser = await User.findByIdAndDelete(id);
    if (!deletedUser) {
      return sendErrorRes(res, 404, null, "User not found");
    }

    sendSuccessRes(res, 200, "User deleted successfully");
  } catch (error) {
    console.error("Error in deleteUser controller:", error);
    sendErrorRes(res, 500, error, "Failed to delete user");
  }
};

export {
  getAllUsers,
  getUserById,
  getAllUsersWithStats,
  getUserProfile,
  updateMyProfile,
  deleteMyAccount,
  updateUser,
  deleteUser,
};
