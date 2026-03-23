import User from "../../models/User.js";
import Candidate from "../../models/Candiate.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";

//Controller for getting all users for Super Admin with pagination, search and filter
const getAllUsers = async (req, res) => {
  try {
    let { page = 1, limit = 10, search, role } = req.query;

    // Convert to numbers (IMPORTANT)
    page = parseInt(page);
    limit = parseInt(limit);

    const skip = (page - 1) * limit;

    // Build filter object
    let filter = {};

    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
      ];
    }

    if (role) {
      filter.role = role;
    }

    //Get total count (WITH FILTER)
    const total = await User.countDocuments(filter);

    //Get paginated data
    const users = await User.find(filter)
      .skip(skip)
      .limit(limit)
      .sort({ createdAt: -1 });

    // Pagination calculations
    const totalPages = Math.ceil(total / limit);
    const hasNextPage = page < totalPages;
    const hasPrevPage = page > 1;

    // 🚀 Send response
    sendPaginatedResponse(
      res,
      users,
      {
        total,
        page,
        limit,
        totalPages,
        hasNextPage,
        hasPrevPage,
      },
      "Users fetched successfully",
    );
  } catch (error) {
    console.error("Error in getAllUsers controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch users");
  }
};

//Controller for getting a user by ID
const getUserById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return sendValidationRes(res, null, "User ID is required");
    }

    const user = await User.findById(id);
    if (!user) {
      return sendErrorRes(res, 404, null, "User not found");
    }

    //Only send Candiate Profile if the user is a candidate
    let candiateProfile = null;
    if (user.role === "candidate") {
      candiateProfile = await Candidate.findOne({ userId: user._id });
    }

    sendSuccessRes(res, 200, "User fetched successfully", {
      user,
      candiateProfile,
    });
  } catch (error) {
    console.error("Error in getUserById controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch user");
  }
};

//Controller for getting user profile
const getUserProfile = async (req, res) => {
  try {
    const userId = req.user.id;

    const user = await User.findById(userId);
    if (!user) {
      return sendErrorRes(res, 404, null, "User not found");
    }

    //Only send Candiate Profile if the user is a candidate
    let candiateProfile = null;
    if (user.role === "candidate") {
      candiateProfile = await Candidate.findOne({ userId: user._id });
    }

    sendSuccessRes(res, 200, "User profile fetched successfully", {
      user,
      candiateProfile,
    });
  } catch (error) {
    console.error("Error in getUserProfile controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch user profile");
  }
};

//Controller for updating a user
const updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return sendValidationRes(res, null, "User ID is required");
    }

    //Only allow updating name and email for now
    const { name, email } = req.body;

    const updateData = {};
    if (name) updateData.name = name;
    if (email) updateData.email = email;

    const updatedUser = await User.findByIdAndUpdate(id, updateData, {
      new: true,
    });
    if (!updatedUser) {
      return sendErrorRes(res, 404, null, "User not found");
    }

    sendSuccessRes(res, 200, "User updated successfully", updatedUser);
  } catch (error) {
    console.error("Error in updateUser controller:", error);
    sendErrorRes(res, 500, error, "Failed to update user");
  }
};

//Controller for deleting a user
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

export { getAllUsers, getUserById, getUserProfile, updateUser, deleteUser };
