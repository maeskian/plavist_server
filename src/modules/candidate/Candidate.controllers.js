import bcrypt from "bcryptjs";
import {
  sendErrorRes,
  sendPaginatedResponse,
  sendSuccessRes,
  sendValidationRes,
} from "../../utils/sendResponse.utils.js";
import { normalizeToArray } from "../../utils/normalizeObject.js";
import { recalculateAndSaveProfileScore } from "../../utils/candidateProfileUtils.js";
import Candidate from "../../models/Candidate.js";
import JobPreference from "../../models/JobPreference.js";
import User from "../../models/User.js";
import { syncProfileStatus } from "../../utils/candidateProfileStatus.utils.js";
import { getProfileCompletionChecklist } from "../../utils/profileCompletion.utils.js";
import { getUploadedFileRef, resolveFileBuffer } from "../../utils/fileStorage.utils.js";
import { toDownloadableUrl } from "../../utils/fileAccess.utils.js";
import { searchCollegesIndia } from "../../services/collegesIndia.service.js";
import { parseResumeToCandidateProfile } from "../../services/AiResumeProfileParser.service.js";

function sanitizeEducationEntries(education) {
  return normalizeToArray(education).map((entry) => {
    const e = { ...entry };
    if (!e.gradeType || !["cgpa", "percentage"].includes(e.gradeType)) {
      delete e.gradeType;
      e.gradeValue = null;
    }
    return e;
  });
}

// ============================================
// CREATE CANDIDATE
// ============================================
const createCandidate = async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      contactPhone,
      contactEmail,
      skills,
      experienceLevel,
      resume,
      workExperience,
      education,
      socialLinks,
      experienceYears,
    } = req.body;

    if (!contactPhone || !contactEmail || !experienceLevel) {
      return sendValidationRes(
        res,
        null,
        "Phone, email and experienceLevel are required",
      );
    }

    const existing = await Candidate.findOne({ userId });
    if (existing) {
      return sendErrorRes(
        res,
        400,
        null,
        "Candidate profile already exists for this user",
      );
    }

    const candidate = await Candidate.create({
      userId,
      contactPhone,
      contactEmail,
      resume: resume || "",
      experienceLevel,
      skills: normalizeToArray(skills),
      workExperience: normalizeToArray(workExperience),
      education: sanitizeEducationEntries(education),
      socialLinks: normalizeToArray(socialLinks),
      experienceYears: experienceYears || {},
      profileStatus: "PROFILE_INCOMPLETE",
      plavistScore: 25,
    });

    await syncProfileStatus(candidate._id);

    const updatedCandidate = await Candidate.findById(candidate._id);

    return sendSuccessRes(
      res,
      201,
      "Candidate profile created successfully",
      updatedCandidate,
    );
  } catch (error) {
    console.error("createCandidate error:", error);
    return sendErrorRes(res, 500, error, "Failed to create candidate profile");
  }
};

// ============================================
// UPDATE BASIC PROFILE
// ============================================
const updateCandidateProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const updates = req.body;

    const candidate = await Candidate.findOne({ userId });
    if (!candidate)
      return sendErrorRes(res, 404, null, "Candidate profile not found");

    const allowedFields = [
      "contactPhone",
      "contactEmail",
      "skills",
      "experienceLevel",
      "experienceYears",
    ];

    allowedFields.forEach((field) => {
      if (updates[field] !== undefined) {
        candidate[field] =
          field === "skills" || field === "experienceYears"
            ? normalizeToArray(updates[field])
            : updates[field];
      }
    });

    await candidate.save();
    await syncProfileStatus(candidate._id);

    const updated = await Candidate.findById(candidate._id).populate(
      "jobPreference",
    );
    return sendSuccessRes(res, 200, "Profile updated successfully", updated);
  } catch (error) {
    console.error("updateCandidateProfile error:", error);
    return sendErrorRes(res, 500, error, "Failed to update profile");
  }
};

// ============================================
// UPDATE SOCIAL LINKS
// ============================================
const updateSocialLinks = async (req, res) => {
  try {
    const userId = req.user.id;
    const { socialLinks } = req.body;

    const candidate = await Candidate.findOne({ userId });
    if (!candidate)
      return sendErrorRes(res, 404, null, "Candidate profile not found");

    candidate.socialLinks = normalizeToArray(socialLinks);
    await candidate.save();
    await recalculateAndSaveProfileScore(candidate._id);

    return sendSuccessRes(
      res,
      200,
      "Social links updated",
      candidate.socialLinks,
    );
  } catch (error) {
    console.error("updateSocialLinks error:", error);
    return sendErrorRes(res, 500, error, "Failed to update social links");
  }
};

// ============================================
// UPDATE WORK EXPERIENCE
// ============================================
const updateWorkExperience = async (req, res) => {
  try {
    const userId = req.user.id;
    const { workExperience } = req.body;

    const candidate = await Candidate.findOne({ userId });
    if (!candidate)
      return sendErrorRes(res, 404, null, "Candidate profile not found");

    candidate.workExperience = normalizeToArray(workExperience);
    await candidate.save();
    await syncProfileStatus(candidate._id);

    return sendSuccessRes(
      res,
      200,
      "Work experience updated",
      candidate.workExperience,
    );
  } catch (error) {
    console.error("updateWorkExperience error:", error);
    return sendErrorRes(res, 500, error, "Failed to update work experience");
  }
};

// ============================================
// UPDATE EDUCATION
// ============================================
const updateEducation = async (req, res) => {
  try {
    const userId = req.user.id;
    const { education } = req.body;

    const candidate = await Candidate.findOne({ userId });
    if (!candidate)
      return sendErrorRes(res, 404, null, "Candidate profile not found");

    candidate.education = sanitizeEducationEntries(education);
    await candidate.save();
    await syncProfileStatus(candidate._id);

    return sendSuccessRes(res, 200, "Education updated", candidate.education);
  } catch (error) {
    console.error("updateEducation error:", error);
    return sendErrorRes(res, 500, error, "Failed to update education");
  }
};

// ============================================
// UPDATE RESUME
// ============================================
const updateResume = async (req, res) => {
  try {
    const userId = req.user.id;
    const resumeRef =
      getUploadedFileRef(req.file) || req.body.resumeUrl?.trim();

    if (!resumeRef)
      return sendValidationRes(res, null, "Resume file or URL is required");

    const candidate = await Candidate.findOne({ userId });
    if (!candidate)
      return sendErrorRes(res, 404, null, "Candidate profile not found");

    candidate.resume = resumeRef;
    await candidate.save();
    await recalculateAndSaveProfileScore(candidate._id);

    return sendSuccessRes(res, 200, "Resume updated successfully", {
      resume: await toDownloadableUrl(candidate.resume),
    });
  } catch (error) {
    console.error("updateResume error:", error);
    return sendErrorRes(res, 500, error, "Failed to update resume");
  }
};

// ============================================
// UPSERT JOB PREFERENCE (+10 score)
// ============================================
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

    const candidate = await Candidate.findOne({ userId });
    if (!candidate)
      return sendErrorRes(res, 404, null, "Candidate profile not found");

    let jobPrefDoc;

    if (candidate.jobPreference) {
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
      jobPrefDoc = await JobPreference.create({
        userId,
        candidateId: candidate._id,
        experiencePreference: normalizeToArray(experiencePreference),
        workTypePreference: normalizeToArray(workTypePreference),
        companySizePreference: normalizeToArray(companySizePreference),
        industryPreference: normalizeToArray(industryPreference),
        locationPreference: normalizeToArray(locationPreference),
      });

      candidate.jobPreference = jobPrefDoc._id;
      await candidate.save();
    }

    // Increase score for having job preference
    await recalculateAndSaveProfileScore(candidate._id);

    return sendSuccessRes(
      res,
      200,
      "Job preference saved successfully",
      jobPrefDoc,
    );
  } catch (error) {
    console.error("upsertJobPreference error:", error);
    return sendErrorRes(res, 500, error, "Failed to save job preference");
  }
};

// ============================================
// GET MY PROFILE
// ============================================
const getMyProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const candidate = await Candidate.findOne({ userId })
      .populate("jobPreference")
      .populate("applications")
      .populate("userId");

    if (!candidate)
      return sendErrorRes(res, 404, null, "Candidate profile not found");

    // Always return fresh completion metrics
    await syncProfileStatus(candidate._id);
    const fresh = await Candidate.findOne({ userId })
      .populate("jobPreference")
      .populate("applications")
      .populate("userId");

    const profile = fresh.toObject();

    if (profile.resume) {
      profile.resume = await toDownloadableUrl(profile.resume);
    }

    return sendSuccessRes(res, 200, "Profile fetched successfully", {
      ...profile,
      profileCompletionPercent: fresh.profileCompletionPercent ?? 0,
      profileCompletionChecklist: getProfileCompletionChecklist(fresh),
    });
  } catch (error) {
    console.error("getMyProfile error:", error);
    return sendErrorRes(res, 500, error, "Failed to fetch profile");
  }
};

// ============================================
// GET CANDIDATE BY ID (Admin)
// ============================================
const getCandidateById = async (req, res) => {
  try {
    const { id } = req.params;
    const candidate = await Candidate.findById(id)
      .populate("jobPreference")
      .populate("applications");

    if (!candidate) return sendErrorRes(res, 404, null, "Candidate not found");

    return sendSuccessRes(
      res,
      200,
      "Candidate fetched successfully",
      candidate,
    );
  } catch (error) {
    console.error("getCandidateById error:", error);
    return sendErrorRes(res, 500, error, "Failed to fetch candidate");
  }
};

// ============================================
// GET ALL CANDIDATES (Admin)
// ============================================
const getAllCandidates = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 10,
      search,
      skills,
      experienceLevel,
      minScore,
      maxScore,
    } = req.query;

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    const filters = {};

    if (experienceLevel) {
      const levels = Array.isArray(experienceLevel)
        ? experienceLevel.flatMap((s) => s.split(",").map((t) => t.trim()))
        : experienceLevel.split(",").map((s) => s.trim());
      filters.experienceLevel = { $in: levels };
    }

    if (skills) {
      const skillsArr = Array.isArray(skills)
        ? skills.flatMap((s) => s.split(",").map((t) => t.trim()))
        : skills.split(",").map((s) => s.trim());
      filters.skills = { $in: skillsArr };
    }

    if (minScore || maxScore) {
      filters.profileScore = {};
      if (minScore) filters.profileScore.$gte = Number(minScore);
      if (maxScore) filters.profileScore.$lte = Number(maxScore);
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

    return sendPaginatedResponse(
      res,
      candidates,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
        hasNextPage: pageNum < Math.ceil(total / limitNum),
        hasPrevPage: pageNum > 1,
      },
      "Candidates fetched successfully",
    );
  } catch (error) {
    console.error("getAllCandidates error:", error);
    return sendErrorRes(res, 500, error, "Failed to fetch candidates");
  }
};

// ============================================
// TOGGLE STATUS (Admin)
// ============================================
const toggleCandidateStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const candidate = await Candidate.findById(id);
    if (!candidate) return sendErrorRes(res, 404, null, "Candidate not found");

    candidate.isActive = !candidate.isActive;
    await candidate.save();

    return sendSuccessRes(
      res,
      200,
      `Candidate ${candidate.isActive ? "activated" : "deactivated"}`,
      candidate,
    );
  } catch (error) {
    console.error("toggleCandidateStatus error:", error);
    return sendErrorRes(res, 500, error, "Failed to toggle status");
  }
};

// ============================================
// DELETE MY PROFILE
// ============================================
const deleteMyProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const { password } = req.body;

    if (!password) return sendValidationRes(res, null, "Password is required");

    const user = await User.findById(userId);
    if (!user) return sendErrorRes(res, 404, null, "User not found");

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return sendErrorRes(res, 401, null, "Invalid password");

    await Candidate.findOneAndDelete({ userId });
    await JobPreference.findOneAndDelete({ userId });

    return sendSuccessRes(res, 200, "Profile deleted successfully");
  } catch (error) {
    console.error("deleteMyProfile error:", error);
    return sendErrorRes(res, 500, error, "Failed to delete profile");
  }
};

// ============================================
// SEARCH COLLEGES (India AISHE API proxy)
// ============================================
const searchColleges = async (req, res) => {
  try {
    const keyword = String(req.query.keyword || req.headers.keyword || "").trim();
    if (keyword.length < 2) {
      return sendSuccessRes(res, 200, "Colleges fetched", []);
    }
    const colleges = await searchCollegesIndia(keyword);
    return sendSuccessRes(res, 200, "Colleges fetched", colleges);
  } catch (error) {
    console.error("searchColleges error:", error);
    return sendErrorRes(res, 502, error, "Failed to search colleges");
  }
};

// ============================================
// PARSE RESUME → structured profile draft (preview)
// ============================================
async function extractResumeText(file) {
  const buffer = file?.buffer || (await resolveFileBuffer(getUploadedFileRef(file)));
  if (!buffer) return "";

  const mime = file?.mimetype || "";
  const name = file?.originalname || "";

  if (mime.includes("pdf") || name.toLowerCase().endsWith(".pdf")) {
    const { default: pdfParse } = await import("pdf-parse/lib/pdf-parse.js");
    const pdfData = await pdfParse(buffer);
    return pdfData.text || "";
  }

  // Plain text / doc fallback — best-effort UTF-8 read
  return buffer.toString("utf8");
}

const parseResumeForProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const candidate = await Candidate.findOne({ userId });
    if (!candidate)
      return sendErrorRes(res, 404, null, "Candidate profile not found");

    if (!req.file) {
      return sendValidationRes(res, null, "Resume file is required");
    }

    const extractedText = await extractResumeText(req.file);
    if (!extractedText.trim()) {
      return sendValidationRes(
        res,
        null,
        "Could not extract text from resume. Try a PDF.",
      );
    }

    const parsed = await parseResumeToCandidateProfile(extractedText);

    // Store resume file if not already set
    const resumeRef = getUploadedFileRef(req.file);
    if (resumeRef && !candidate.resume) {
      candidate.resume = resumeRef;
      await candidate.save();
      await syncProfileStatus(candidate._id);
    }

    return sendSuccessRes(res, 200, "Resume parsed successfully", {
      parsed,
      resumeStored: Boolean(resumeRef),
    });
  } catch (error) {
    console.error("parseResumeForProfile error:", error);
    return sendErrorRes(res, 500, error, "Failed to parse resume");
  }
};

// ============================================
// APPLY PARSED PROFILE (after user review)
// ============================================
const applyParsedProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      contactPhone,
      contactEmail,
      skills,
      experienceLevel,
      experienceYears,
      education,
      workExperience,
    } = req.body;

    const candidate = await Candidate.findOne({ userId });
    if (!candidate)
      return sendErrorRes(res, 404, null, "Candidate profile not found");

    if (contactPhone !== undefined) candidate.contactPhone = contactPhone;
    if (contactEmail !== undefined) candidate.contactEmail = contactEmail;
    if (skills !== undefined) candidate.skills = normalizeToArray(skills);
    if (experienceLevel !== undefined)
      candidate.experienceLevel = experienceLevel;
    if (experienceYears !== undefined)
      candidate.experienceYears = experienceYears;
    if (education !== undefined)
      candidate.education = sanitizeEducationEntries(education);
    if (workExperience !== undefined)
      candidate.workExperience = normalizeToArray(workExperience);

    await candidate.save();
    await syncProfileStatus(candidate._id);

    const updated = await Candidate.findById(candidate._id).populate(
      "jobPreference",
    );

    return sendSuccessRes(res, 200, "Profile updated from resume", {
      ...updated.toObject(),
      profileCompletionPercent: updated.profileCompletionPercent ?? 0,
      profileCompletionChecklist: getProfileCompletionChecklist(updated),
    });
  } catch (error) {
    console.error("applyParsedProfile error:", error);
    return sendErrorRes(res, 500, error, "Failed to apply profile");
  }
};

// Placeholder for future
const createCandidateWithResume = async (req, res) => {
  return sendSuccessRes(res, 501, "Feature coming soon");
};

const updateCandidate = async (req, res) => {
  return sendSuccessRes(res, 501, "Use specific update endpoints instead");
};

// Final named export
export {
  createCandidate,
  updateCandidateProfile,
  updateSocialLinks,
  updateWorkExperience,
  updateEducation,
  updateResume,
  upsertJobPreference,
  getMyProfile,
  getCandidateById,
  getAllCandidates,
  toggleCandidateStatus,
  deleteMyProfile,
  createCandidateWithResume,
  updateCandidate,
  searchColleges,
  parseResumeForProfile,
  applyParsedProfile,
};
