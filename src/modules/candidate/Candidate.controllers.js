import Candidate from "../../models/Candiate.js";
import JobPreference from "../../models/JobPreference.js";
import { normalizeToArray } from "../../utils/normalizeObject.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";
import User from "../../models/User.js";
import bcrypt from "bcryptjs";

/**
 * Super Admin
 * - Get All Candiate
 * - All the companies they applied to
 * - There Applications
 * - There general Interview
 * - There Job Specific Interview
 *
 * Candiate
 * - Make Profile
 * - Fill All with Resume
 * - Fill Manually
 * - Edit Profile
 */

//Controller for creating a candidate - Manually
const createCandidate = async (req, res) => {
  try {
    const userId = req.user.id;

    const {
      contactPhone,
      contactEmail,
      skills,
      experienceLevel,
      resume,
      workExperince,
      education,
      socialLinks,
      experienceYears,
    } = req.body;

    if (!contactPhone || !contactEmail || !resume) {
      return sendValidationRes(
        res,
        null,
        "Phone number, email and resume are required",
      );
    }

    const existingCandidate = await Candidate.findOne({ userId });
    if (existingCandidate) {
      return sendErrorRes(res, 400, null, "Candidate already exists");
    }

    const candidate = await Candidate.create({
      userId,
      contactPhone,
      contactEmail,
      resume,
      experienceLevel,
      skills: normalizeToArray(skills),
      workExperince: normalizeToArray(workExperince),
      education: normalizeToArray(education),
      socialLinks: normalizeToArray(socialLinks),

      experienceYears: experienceYears
        ? {
            years: experienceYears.years || 0,
            months: experienceYears.months || 0,
            isFresher: experienceYears.isFresher || false,
          }
        : undefined,
    });

    return sendSuccessRes(
      res,
      201,
      "Candidate created successfully",
      candidate,
    );
  } catch (error) {
    console.error(error);
    return sendErrorRes(res, 500, error, "Failed to create candidate");
  }
};

//For adding and then updating job preferance
const upsertJobPreference = async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      experiencePreference,
      workTypePreference,
      companySizePreference,
      industryPreference,
      locationPreference,
    } = req.body;

    // Step 1: Find candidate
    const candidate = await Candidate.findOne({ userId });

    if (!candidate) {
      return sendErrorRes(res, 404, null, "Candidate profile not found");
    }

    let jobPrefDoc;

    // Step 2: Check if jobPreference already exists
    if (candidate.jobPreference) {
      // 🔁 UPDATE
      jobPrefDoc = await JobPreference.findByIdAndUpdate(
        candidate.jobPreference,
        {
          experiencePreference: normalizeToArray(experiencePreference),
          workTypePreference: normalizeToArray(workTypePreference),
          companySizePreference: normalizeToArray(companySizePreference),
          industryPreference: normalizeToArray(industryPreference),
          locationPreference: normalizeToArray(locationPreference),
        },
        { new: true },
      );
    } else {
      // 🆕 CREATE
      jobPrefDoc = await JobPreference.create({
        userId,
        candidateId: candidate._id,
        experiencePreference: normalizeToArray(experiencePreference),
        workTypePreference: normalizeToArray(workTypePreference),
        companySizePreference: normalizeToArray(companySizePreference),
        industryPreference: normalizeToArray(industryPreference),
        locationPreference: normalizeToArray(locationPreference),
      });

      // link back to candidate
      candidate.jobPreference = jobPrefDoc._id;
      await candidate.save();
    }

    return sendSuccessRes(
      res,
      200,
      "Job preference saved successfully",
      jobPrefDoc,
    );
  } catch (error) {
    console.error(error);
    return sendErrorRes(res, 500, error, "Failed to save job preference");
  }
};

//Controller for getting all candidates - with pagination and search for super admin and admin
const getAllCandidates = async (req, res) => {
  try {
    const {
      page,
      limit,
      search,
      skills,
      experienceLevel,
      minScore,
      maxScore,
      createdAt,
    } = req.query;

    const pageNum = parseInt(page) || 1;
    const limitNum = parseInt(limit) || 10;
    const skip = (pageNum - 1) * limitNum;

    const filters = {};

    if (experienceLevel) {
      filters.experienceLevel = experienceLevel;
    }

    if (skills) {
      const skillsArray = Array.isArray(skills)
        ? skills.flatMap((s) => s.split(",").map((t) => t.trim()))
        : skills.split(",").map((s) => s.trim());
      filters.skills = { $in: skillsArray };
    }

    if (experienceLevel) {
      const experienceLevels = Array.isArray(experienceLevel)
        ? experienceLevel.flatMap((s) => s.split(",").map((t) => t.trim()))
        : experienceLevel.split(",").map((s) => s.trim());
      filters.experienceLevel = { $in: experienceLevels };
    }

    if (createdAt) {
      const date = new Date(createdAt);
      const nextDate = new Date(date);
      nextDate.setDate(nextDate.getDate() + 1);
      filters.createdAt = { $gte: date, $lt: nextDate };
    }

    if (minScore || maxScore) {
      filters.profileScore = {};

      if (minScore) {
        filters.profileScore.$gte = Number(minScore);
      }

      if (maxScore) {
        filters.profileScore.$lte = Number(maxScore);
      }
    }

    if (search) {
      filters.$or = [
        { contactEmail: { $regex: search, $options: "i" } },
        { skills: { $regex: search, $options: "i" } },
      ];
    }

    const candidates = await Candidate.find(filters)
      .skip(skip)
      .limit(limitNum)
      .populate("jobPreference")
      .sort({ createdAt: -1 });

    const total = await Candidate.countDocuments(filters);

    // Pagination calculations
    const totalPages = Math.ceil(total / limitNum);
    const hasNextPage = pageNum < totalPages;
    const hasPrevPage = pageNum > 1;

    return sendPaginatedResponse(
      res,
      candidates,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
        hasNextPage,
        hasPrevPage,
      },
      "Candiates fetched successfully",
    );
  } catch (error) {
    console.error("Error in getCandidates controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch candidates");
  }
};

//Controller for getting own candidate profile
const getMyProfile = async (req, res) => {
  try {
    const userId = req.user.id;

    const candidate = await Candidate.findOne({ userId })
      .populate("jobPreference")
      .populate("applications");

    if (!candidate) {
      return sendErrorRes(res, 404, null, "Candidate profile not found");
    }

    return sendSuccessRes(
      res,
      200,
      "Candidate profile fetched successfully",
      candidate,
    );
  } catch (error) {
    console.error(error);
    return sendErrorRes(res, 500, error, "Failed to fetch profile");
  }
};

//Controller for getting a candidate by ID
const getCandidateById = async (req, res) => {
  try {
    const { id } = req.params;

    const candidate = await Candidate.findById(id)
      .populate("jobPreference")
      .populate("applications");

    if (!candidate) {
      return sendErrorRes(res, 404, null, "Candidate not found");
    }

    return sendSuccessRes(
      res,
      200,
      "Candidate fetched successfully",
      candidate,
    );
  } catch (error) {
    console.error(error);
    return sendErrorRes(res, 500, error, "Failed to fetch candidate");
  }
};

const toggleCandidateStatus = async (req, res) => {
  try {
    const { id } = req.params;

    const candidate = await Candidate.findById(id);

    if (!candidate) {
      return sendErrorRes(res, 404, null, "Candidate not found");
    }

    candidate.isActive = !candidate.isActive;
    await candidate.save();

    return sendSuccessRes(
      res,
      200,
      `Candidate ${candidate.isActive ? "activated" : "deactivated"}`,
      candidate,
    );
  } catch (error) {
    console.error(error);
    return sendErrorRes(res, 500, error, "Failed to update status");
  }
};

//Controller for deleting a candidate
const deleteMyProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const { password } = req.body;

    if (!password) {
      return sendValidationRes(res, null, "Password is required");
    }

    const user = await User.findById(userId);

    if (!user) {
      return sendErrorRes(res, 404, null, "User not found");
    }

    // Compare password
    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
      return sendErrorRes(res, 401, null, "Invalid password");
    }

    // Delete candidate
    await Candidate.findOneAndDelete({ userId });

    // Delete job preference
    await JobPreference.findOneAndDelete({ userId });

    // Optional: delete user account also
    await User.findByIdAndDelete(userId);

    return sendSuccessRes(res, 200, "Profile deleted successfully");
  } catch (error) {
    console.error(error);
    return sendErrorRes(res, 500, error, "Failed to delete profile");
  }
};

//Controller for creating a candidate - Auto Fill with resume
//TODO: Implement this later on as a feature for fast
const createCandidateWithResume = async (req, res) => {
  try {
    const userId = req.user.id;

    sendSuccessRes(res, 201, "Candidate created successfully");
  } catch (error) {
    console.error("Error in createCandidate controller:", error);
    sendErrorRes(res, 500, error, "Failed to create candidate");
  }
};

//Controller for updating a candidate
//TODO: This will be impleted later on
const updateCandidate = async (req, res) => {
  try {
    sendSuccessRes(res, 200, "Candidate updated successfully");
  } catch (error) {
    console.error("Error in updateCandidate controller:", error);
    sendErrorRes(res, 500, error, "Failed to update candidate");
  }
};

export {
  createCandidate,
  upsertJobPreference,
  getAllCandidates,
  getMyProfile,
  getCandidateById,
  updateCandidate,
  deleteMyProfile,
  toggleCandidateStatus,
};
