import Jobs from "../../models/Jobs.js";
import Company from "../../models/Company.js";
import Skill from "../../models/Skills.js";
import { createAiJob } from "../../services/AiJobCreation.js";
import { generateSlug } from "../../utils/generateSlug.utils.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";
import Application from "../../models/Application.js";
import mongoose from "mongoose";
import { notifyMatchingCandidates } from "../../services/notifyTalentPool.service.js";
import { assertCanPublishJob } from "../../services/subscription.service.js";

// Normalize skills: lowercase + trim, remove blanks, deduplicate
const normalizeSkills = (raw) => {
  const arr = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return [...new Set(arr.map((s) => s.toLowerCase().trim()).filter(Boolean))];
};

// Upsert skills into the Skills collection so they become discoverable
const registerSkills = async (skills) => {
  if (!skills.length) return;
  await Skill.bulkWrite(
    skills.map((name) => ({
      updateOne: {
        filter: { name },
        update: { $setOnInsert: { name } },
        upsert: true,
      },
    })),
    { ordered: false },
  );
};

const defaultApplicationDeadline = () => {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d;
};

const defaultCurrencyForJobType = (jobType) =>
  jobType === "World Wide" ? "USD" : "INR";

const buildLocationObj = (location) => {
  const locationObj = {};
  if (location && typeof location === "object") {
    if (location.address) locationObj.address = location.address;
    if (location.city) locationObj.city = location.city;
    if (location.state) locationObj.state = location.state;
    if (location.zip) locationObj.zip = location.zip;
  }
  return locationObj;
};

//Controller for creating a job manually
const createJob = async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      title,
      description,
      jobType,
      mode,
      workType,
      experienceLevel,
      applicationDeadline,
      skills,
      location,
      salary,
      currency,
      disclosed,
      equity,
      status,
    } = req.body;

    const jobStatus = status || "draft";

    if (!title?.trim() || !description?.trim()) {
      return sendValidationRes(res, null, "Title and description are required");
    }

    if (jobStatus === "published") {
      if (!jobType) {
        return sendValidationRes(res, null, "Job type is required");
      }
      if (!workType || !experienceLevel) {
        return sendValidationRes(
          res,
          null,
          "Work type and experience level are required",
        );
      }
      const normalizedSkillsCheck = normalizeSkills(skills);
      if (!normalizedSkillsCheck.length) {
        return sendValidationRes(res, null, "At least one skill is required");
      }
      const salaryDisclosed = disclosed !== false;
      if (salaryDisclosed && (salary === undefined || salary === null)) {
        return sendValidationRes(
          res,
          null,
          "Salary is required when salary is disclosed",
        );
      }
    }

    const slug = generateSlug(title);

    const existingJob = await Jobs.findOne({ slug });
    if (existingJob) {
      return sendErrorRes(res, 400, null, "Job with this slug already exists");
    }

    const existingCompany = await Company.findOne({ createdBy: userId });
    if (!existingCompany) {
      return sendErrorRes(
        res,
        400,
        null,
        "Create your company profile before posting jobs.",
      );
    }

    if (jobStatus === "published") {
      const check = await assertCanPublishJob(existingCompany._id, userId);
      if (!check.allowed) {
        return sendErrorRes(res, 403, { code: check.code, ...check }, check.message);
      }
    }

    const locationObj = buildLocationObj(location);
    const normalizedSkills = normalizeSkills(skills);
    await registerSkills(normalizedSkills);

    const salaryDisclosed = disclosed !== false;
    const resolvedCurrency =
      currency || defaultCurrencyForJobType(jobType);

    const newJob = await Jobs.create({
      title: title.trim(),
      slug,
      createdBy: userId,
      companyId: existingCompany._id,
      description,
      jobType,
      mode: mode || "remote",
      workType: workType || "full-time",
      experienceLevel: experienceLevel || "mid-level",
      applicationDeadline: applicationDeadline
        ? new Date(applicationDeadline)
        : defaultApplicationDeadline(),
      skills: normalizedSkills.length ? normalizedSkills : ["general"],
      location: locationObj,
      salary: salaryDisclosed ? salary ?? null : null,
      currency: resolvedCurrency,
      disclosed: salaryDisclosed,
      equity: equity ?? 0,
      status: jobStatus,
    });

    if (newJob.status === "published") {
      notifyMatchingCandidates(newJob._id).catch((e) =>
        console.error("[Jobs] talent pool notify:", e.message),
      );
    }

    sendSuccessRes(res, 201, "Job created successfully", { job: newJob });
  } catch (error) {
    console.error("Error in createJob controller:", error);
    sendErrorRes(res, 500, error, "Failed to create job");
  }
};

// Generate AI job draft only (no database write)
const generateJobDraftWithAI = async (req, res) => {
  try {
    const {
      title,
      description,
      jobType,
      mode,
      workType,
      experienceLevel,
      applicationDeadline,
      skills,
      location,
      salary,
      disclosed,
      equity,
      currency,
    } = req.body;

    if (!title?.trim() || !description?.trim() || !jobType) {
      return sendValidationRes(
        res,
        null,
        "Title, description, and jobType are required",
      );
    }

    const slug = generateSlug(title);
    const overrides = { workType };
    if (mode) overrides.mode = mode;
    if (experienceLevel) overrides.experienceLevel = experienceLevel;
    if (applicationDeadline)
      overrides.applicationDeadline = applicationDeadline;
    if (skills) overrides.skills = Array.isArray(skills) ? skills : [skills];
    if (location && typeof location === "object" && Object.keys(location).length > 0)
      overrides.location = location;
    if (salary !== undefined) overrides.salary = salary;
    if (disclosed !== undefined) overrides.disclosed = disclosed;
    if (equity !== undefined) overrides.equity = equity;

    const aiJob = await createAiJob(
      title,
      description,
      slug,
      jobType,
      overrides,
    );

    const normalizedSkills = normalizeSkills(aiJob.skills);

    return sendSuccessRes(res, 200, "AI job draft generated", {
      draft: {
        title: aiJob.title || title,
        description: aiJob.description || description,
        jobType,
        mode: aiJob.mode || mode || "remote",
        workType: aiJob.workType || workType || "full-time",
        experienceLevel: aiJob.experienceLevel || experienceLevel || "mid-level",
        applicationDeadline: aiJob.applicationDeadline,
        skills: normalizedSkills,
        location: aiJob.location || buildLocationObj(location),
        salary: aiJob.disclosed === false ? null : aiJob.salary ?? null,
        currency: currency || defaultCurrencyForJobType(jobType),
        disclosed: aiJob.disclosed !== false,
        equity: aiJob.equity ?? 0,
        status: "draft",
      },
    });
  } catch (error) {
    console.error("Error in generateJobDraftWithAI:", error);
    return sendErrorRes(res, 500, error, "Failed to generate AI job draft");
  }
};

//Controller for creating a job with AI (persists as draft by default)
const createJobWithAI = async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      title,
      description,
      jobType,
      mode,
      workType,
      experienceLevel,
      applicationDeadline,
      skills,
      location,
      salary,
      disclosed,
      equity,
    } = req.body;

    if (!title || !description || !jobType) {
      return sendValidationRes(
        res,
        null,
        "Title, description, and jobType are required",
      );
    }

    const slug = generateSlug(title);

    const existingJob = await Jobs.findOne({ slug });
    if (existingJob) {
      return sendErrorRes(res, 400, null, "Job with this slug already exists");
    }

    const existingCompany = await Company.findOne({ createdBy: userId });
    if (!existingCompany) {
      return sendErrorRes(
        res,
        400,
        null,
        "No company found for the user. Please create a company first.",
      );
    }

    // Build overrides from user-provided optional fields so AI respects them
    const overrides = { workType };
    if (mode) overrides.mode = mode;
    if (experienceLevel) overrides.experienceLevel = experienceLevel;
    if (applicationDeadline)
      overrides.applicationDeadline = applicationDeadline;
    if (skills) overrides.skills = Array.isArray(skills) ? skills : [skills];
    if (
      location &&
      typeof location === "object" &&
      Object.keys(location).length > 0
    )
      overrides.location = location;
    if (salary !== undefined) overrides.salary = salary;
    if (disclosed !== undefined) overrides.disclosed = disclosed;
    if (equity !== undefined) overrides.equity = equity;

    const aiJob = await createAiJob(
      title,
      description,
      slug,
      jobType,
      overrides,
    );

    const normalizedSkills = normalizeSkills(aiJob.skills);
    await registerSkills(normalizedSkills);

    const jobStatus = req.body.status || "draft";
    const salaryDisclosed = aiJob.disclosed !== false;

    if (jobStatus === "published") {
      const check = await assertCanPublishJob(existingCompany._id, userId);
      if (!check.allowed) {
        return sendErrorRes(res, 403, { code: check.code, ...check }, check.message);
      }
    }

    const newJob = await Jobs.create({
      title: aiJob.title || title,
      slug,
      description: aiJob.description || description,
      mode: aiJob.mode,
      workType: aiJob.workType,
      jobType,
      experienceLevel: aiJob.experienceLevel,
      applicationDeadline: aiJob.applicationDeadline
        ? new Date(aiJob.applicationDeadline)
        : defaultApplicationDeadline(),
      skills: normalizedSkills.length ? normalizedSkills : ["general"],
      location: aiJob.location,
      salary: salaryDisclosed ? aiJob.salary ?? null : null,
      currency:
        req.body.currency || defaultCurrencyForJobType(jobType),
      disclosed: salaryDisclosed,
      equity: aiJob.equity ?? 0,
      createdBy: userId,
      companyId: existingCompany._id,
      status: jobStatus,
    });

    if (newJob.status === "published") {
      notifyMatchingCandidates(newJob._id).catch((e) =>
        console.error("[Jobs] talent pool notify:", e.message),
      );
    }

    sendSuccessRes(res, 201, "Job created with AI successfully", {
      job: newJob,
    });
  } catch (error) {
    console.error("Error in createJobWithAI controller:", error);
    sendErrorRes(res, 500, error, "Failed to create job with AI");
  }
};

//Controller for getting jobs created by me
const getMyJobs = async (req, res) => {
  try {
    const userId = req.user.id;
    const { page, limit, search, skills, experienceLevel, workType } =
      req.query;

    const pageNum = parseInt(page) || 1;
    const limitNum = parseInt(limit) || 10;
    const skip = (pageNum - 1) * limitNum;

    const filter = {};

    if (search) {
      filter.$or = [
        { title: { $regex: search, $options: "i" } },
        { description: { $regex: search, $options: "i" } },
      ];
    }

    if (skills) {
      const skillsArray = Array.isArray(skills)
        ? skills.flatMap((s) => s.split(",").map((t) => t.trim()))
        : skills.split(",").map((s) => s.trim());
      filter.skills = { $in: skillsArray };
    }

    if (experienceLevel) {
      filter.experienceLevel = experienceLevel;
    }

    if (workType) {
      filter.workType = workType;
    }

    filter.createdBy = userId;

    const myJobs = await Jobs.find(filter)
      .skip(skip)
      .limit(limitNum)
      .sort({ createdAt: -1 });

    //Get Total count for pagination
    const total = await Jobs.countDocuments(filter);

    // Pagination calculations
    const totalPages = Math.ceil(total / limitNum);
    const hasNextPage = pageNum < totalPages;
    const hasPrevPage = pageNum > 1;

    sendPaginatedResponse(
      res,
      myJobs,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
        hasNextPage,
        hasPrevPage,
      },
      "My jobs fetched successfully",
    );
  } catch (error) {
    console.error("Error in getMyJobs controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch my jobs");
  }
};

//Controller for getting all jobs
const getJobs = async (req, res) => {
  try {
    const {
      page,
      limit,
      search,
      skills,
      experienceLevel,
      workType,
      createdAt,
    } = req.query;

    const pageNum = parseInt(page) || 1;
    const limitNum = parseInt(limit) || 10;
    const skip = (pageNum - 1) * limitNum;

    // Gate-keeping: only published roles are visible on the public job board
    const filter = { status: "published" };

    if (search) {
      filter.$or = [
        { title: { $regex: search, $options: "i" } },
        { description: { $regex: search, $options: "i" } },
      ];
    }

    if (skills) {
      const skillsArray = Array.isArray(skills)
        ? skills.flatMap((s) => s.split(",").map((t) => t.trim()))
        : skills.split(",").map((s) => s.trim());
      filter.skills = { $in: skillsArray };
    }

    if (experienceLevel) {
      const experienceLevels = Array.isArray(experienceLevel)
        ? experienceLevel.flatMap((s) => s.split(",").map((t) => t.trim()))
        : experienceLevel.split(",").map((s) => s.trim());
      filter.experienceLevel = { $in: experienceLevels };
    }

    if (workType) {
      const workTypes = Array.isArray(workType)
        ? workType.flatMap((s) => s.split(",").map((t) => t.trim()))
        : workType.split(",").map((s) => s.trim());
      filter.workType = { $in: workTypes };
    }

    if (createdAt) {
      const date = new Date(createdAt);
      const nextDate = new Date(date);
      nextDate.setDate(nextDate.getDate() + 1);
      filter.createdAt = { $gte: date, $lt: nextDate };
    }

    const jobs = await Jobs.find(filter)
      .skip(skip)
      .limit(limitNum)
      .sort({ createdAt: -1 });

    //Get Total count for pagination
    const total = await Jobs.countDocuments(filter);

    // Pagination calculations
    const totalPages = Math.ceil(total / limitNum);
    const hasNextPage = pageNum < totalPages;
    const hasPrevPage = pageNum > 1;

    sendPaginatedResponse(
      res,
      jobs,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
        hasNextPage,
        hasPrevPage,
      },
      "Jobs fetched successfully",
    );
  } catch (error) {
    console.error("Error in getJobs controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch jobs");
  }
};

//Controller for getting a job by ID
const getJobById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return sendErrorRes(res, 400, null, "Job ID is required");
    }
    const job = await Jobs.findById(id).populate(
      "companyId",
      "name description logo size industry socialMedia location",
    );
    if (!job) {
      return sendErrorRes(res, 404, null, "Job not found");
    }
    sendSuccessRes(res, 200, "Job fetched successfully", job);
  } catch (error) {
    console.error("Error in getJobById controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch job");
  }
};

//Controller for updating a job like status and all other details
const updateJob = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return sendErrorRes(res, 400, null, "Job ID is required");
    }

    const previous = await Jobs.findById(id);
    const userId = req.user.id;

    if (
      req.body.status === "published" &&
      previous?.status !== "published" &&
      previous?.companyId
    ) {
      const check = await assertCanPublishJob(previous.companyId, userId);
      if (!check.allowed) {
        return sendErrorRes(res, 403, { code: check.code, ...check }, check.message);
      }
    }

    const job = await Jobs.findByIdAndUpdate(id, req.body, { new: true });
    if (!job) {
      return sendErrorRes(res, 404, null, "Job not found");
    }

    if (
      job.status === "published" &&
      previous?.status !== "published"
    ) {
      notifyMatchingCandidates(job._id).catch((e) =>
        console.error("[Jobs] talent pool notify:", e.message),
      );
    }

    sendSuccessRes(res, 200, "Job updated successfully", job);
  } catch (error) {
    console.error("Error in updateJob controller:", error);
    sendErrorRes(res, 500, error, "Failed to update job");
  }
};

//Controller for deleting a job
const deleteJob = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return sendErrorRes(res, 400, null, "Job ID is required");
    }

    const job = await Jobs.findByIdAndDelete(id);
    if (!job) {
      return sendErrorRes(res, 404, null, "Job not found");
    }

    sendSuccessRes(res, 200, "Job deleted successfully", job);
  } catch (error) {
    console.error("Error in deleteJob controller:", error);
    sendErrorRes(res, 500, error, "Failed to delete job");
  }
};

//Get Job Stats - Number of Total Appplications, Pending Applications, SHortlisted application, AI Interview Done
const singleJobStat = async (req, res) => {
  try {
    const userId = req.user.id;
    const { id } = req.params;
    if (!id) {
      return sendErrorRes(res, 400, null, "Job ID is required");
    }

    const job = await Jobs.findById({ _id: id, createdBy: userId });
    if (!job) {
      return sendErrorRes(res, 404, null, "Job not found");
    }

    //this aggregation will give us total applications, pending applications, shortlisted applications and ai interviews done for a particular job
    const statsAgg = await Application.aggregate([
      //Here $match is used to filter applications for the particular jobId
      { $match: { jobId: new mongoose.Types.ObjectId(id) } },

      //Here we are grouping the applications and calculating the total applications, pending applications, shortlisted applications and ai interviews done using $sum and $cond
      {
        $group: {
          //_id : null means we are grouping all the applications together, we can also group by jobId if we want stats for multiple jobs in one go
          _id: null,
          totalApplications: { $sum: 1 },
          pendingApplications: {
            $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
          },
          shortlistedApplications: {
            $sum: { $cond: [{ $eq: ["$status", "shortlisted"] }, 1, 0] },
          },
          aiInterviewsDone: {
            $sum: {
              $cond: [{ $eq: ["$status", "ai_interview_complete"] }, 1, 0],
            },
          },
          ai_shortlisted: {
            $sum: {
              $cond: [{ $eq: ["$status", "ai_shortlisted"] }, 1, 0],
            },
          },
          ai_rejected: {
            $sum: {
              $cond: [{ $eq: ["$status", "ai_rejected"] }, 1, 0],
            },
          },
        },
      },
    ]);

    const stats = statsAgg[0] || {
      totalApplications: 0,
      pendingApplications: 0,
      shortlistedApplications: 0,
      ai_shortlisted: 0,
      ai_rejected: 0,
    };

    sendSuccessRes(res, 200, "Job stats fetched successfully", stats);
  } catch (error) {
    console.log("Error while getting Single Job Stat:", error);
    return sendErrorRes(res, 500, error, "Failed to get job stats");
  }
};

//Get Stats for all Jobs created by me - Total Jobs, Total Published Jobs, Total Draft Jobs, Total Closed Jobs, Total Paused Jobs
const jobsStats = async (req, res) => {
  try {
    const userId = req.user.id;

    const statsAgg = await Jobs.aggregate([
      {
        $match: {
          createdBy: new mongoose.Types.ObjectId(userId),
        },
      },
      {
        $group: {
          _id: null,
          totalJobs: { $sum: 1 },

          totalPublishedJobs: {
            $sum: {
              $cond: [{ $eq: ["$status", "published"] }, 1, 0],
            },
          },

          totalDraftJobs: {
            $sum: {
              $cond: [{ $eq: ["$status", "draft"] }, 1, 0],
            },
          },

          totalClosedJobs: {
            $sum: {
              $cond: [{ $eq: ["$status", "closed"] }, 1, 0],
            },
          },

          totalPausedJobs: {
            $sum: {
              $cond: [{ $eq: ["$status", "paused"] }, 1, 0],
            },
          },
        },
      },
    ]);

    const stats = statsAgg[0] || {
      totalJobs: 0,
      totalPublishedJobs: 0,
      totalDraftJobs: 0,
      totalClosedJobs: 0,
      totalPausedJobs: 0,
    };

    return sendSuccessRes(res, 200, "Jobs stats fetched successfully", stats);
  } catch (error) {
    console.log("Error while getting all Jobs Stats: ", error);
    return sendErrorRes(res, 500, error, "Failed to get jobs stats");
  }
};

// ─── Super Admin: Get ALL jobs across all companies ───
const getAllJobsAdmin = async (req, res) => {
  try {
    const { page, limit, search, status, experienceLevel, workType } =
      req.query;
    const pageNum = parseInt(page) || 1;
    const limitNum = parseInt(limit) || 10;
    const skip = (pageNum - 1) * limitNum;

    const filter = {};
    if (search) {
      filter.$or = [
        { title: { $regex: search, $options: "i" } },
        { description: { $regex: search, $options: "i" } },
      ];
    }
    if (status) filter.status = status;
    if (experienceLevel) filter.experienceLevel = experienceLevel;
    if (workType) filter.workType = workType;

    const [jobs, total] = await Promise.all([
      Jobs.find(filter)
        .populate("companyId", "name")
        .populate("createdBy", "name email")
        .skip(skip)
        .limit(limitNum)
        .sort({ createdAt: -1 }),
      Jobs.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / limitNum);
    sendPaginatedResponse(
      res,
      jobs,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
        hasNextPage: pageNum < totalPages,
        hasPrevPage: pageNum > 1,
      },
      "All jobs fetched successfully",
    );
  } catch (error) {
    console.error("Error in getAllJobsAdmin controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch all jobs");
  }
};

// ─── Super Admin: Platform-wide job stats ───
const jobsStatsAdmin = async (req, res) => {
  try {
    const statsAgg = await Jobs.aggregate([
      {
        $group: {
          _id: null,
          totalJobs: { $sum: 1 },
          totalPublishedJobs: {
            $sum: { $cond: [{ $eq: ["$status", "published"] }, 1, 0] },
          },
          totalDraftJobs: {
            $sum: { $cond: [{ $eq: ["$status", "draft"] }, 1, 0] },
          },
          totalClosedJobs: {
            $sum: { $cond: [{ $eq: ["$status", "closed"] }, 1, 0] },
          },
          totalPausedJobs: {
            $sum: { $cond: [{ $eq: ["$status", "paused"] }, 1, 0] },
          },
        },
      },
    ]);

    const stats = statsAgg[0] || {
      totalJobs: 0,
      totalPublishedJobs: 0,
      totalDraftJobs: 0,
      totalClosedJobs: 0,
      totalPausedJobs: 0,
    };

    return sendSuccessRes(
      res,
      200,
      "Platform jobs stats fetched successfully",
      stats,
    );
  } catch (error) {
    console.log("Error while getting admin jobs stats:", error);
    return sendErrorRes(res, 500, error, "Failed to get platform jobs stats");
  }
};

export {
  createJob,
  generateJobDraftWithAI,
  createJobWithAI,
  getMyJobs,
  getJobs,
  getJobById,
  updateJob,
  deleteJob,
  singleJobStat,
  jobsStats,
  getAllJobsAdmin,
  jobsStatsAdmin,
};
