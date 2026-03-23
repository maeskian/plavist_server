import Jobs from "../../models/Jobs.js";
import Company from "../../models/Company.js";
import { createAiJob } from "../../services/AiJobCreation.js";
import { generateSlug } from "../../utils/generateSlug.utils.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";

//Controller for creating a job manually
const createJob = async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      title,
      description,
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

    if (!title || !description) {
      return sendValidationRes(res, null, "Title and description are required");
    }

    const slug = generateSlug(title);

    const existingJob = await Jobs.findOne({ slug });
    if (existingJob) {
      return sendErrorRes(res, 400, null, "Job with this slug already exists");
    }

    const existingCompany = await Company.findOne({ createdBy: userId });

    const locationObj = {};
    if (location && typeof location === "object") {
      if (location.address) locationObj.address = location.address;
      if (location.city) locationObj.city = location.city;
      if (location.state) locationObj.state = location.state;
      if (location.zip) locationObj.zip = location.zip;
    }

    const toArray = (val) => {
      if (!val) return [];
      return Array.isArray(val) ? val : [val];
    };

    const newJob = await Jobs.create({
      title,
      slug,
      createdBy: userId,
      companyId: existingCompany ? existingCompany._id : null,
      description,
      mode,
      workType,
      experienceLevel,
      applicationDeadline,
      skills: toArray(skills),
      location: locationObj,
      salary,
      disclosed,
      equity,
    });

    sendSuccessRes(res, 201, "Job created successfully", { job: newJob });
  } catch (error) {
    console.error("Error in createJob controller:", error);
    sendErrorRes(res, 500, error, "Failed to create job");
  }
};

//Controller for creating a job with AI
const createJobWithAI = async (req, res) => {
  try {
    const userId = req.user.id;
    const { title, description } = req.body;

    if (!title || !description) {
      return sendValidationRes(res, null, "Title and description are required");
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

    const aiJob = await createAiJob(title, description, slug);

    const newJob = await Jobs.create({
      title: aiJob.title || title,
      slug,
      description: aiJob.description || description,
      mode: aiJob.mode,
      workType: aiJob.workType,
      experienceLevel: aiJob.experienceLevel,
      applicationDeadline: aiJob.applicationDeadline,
      skills: aiJob.skills,
      location: aiJob.location,
      salary: aiJob.salary,
      disclosed: aiJob.disclosed,
      equity: aiJob.equity,
      createdBy: userId,
      companyId: existingCompany._id,
      status: "draft",
    });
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
      const skillsArray = Array.isArray(skills) ? skills : [skills];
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

    const filter = {};

    if (search) {
      filter.$or = [
        { title: { $regex: search, $options: "i" } },
        { description: { $regex: search, $options: "i" } },
      ];
    }

    if (skills) {
      const skillsArray = Array.isArray(skills) ? skills : [skills];
      filter.skills = { $in: skillsArray };
    }

    if (experienceLevel) {
      filter.experienceLevel = experienceLevel;
    }

    if (workType) {
      filter.workType = workType;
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

    const job = await Jobs.findByIdAndUpdate(id, req.body, { new: true });
    if (!job) {
      return sendErrorRes(res, 404, null, "Job not found");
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

export {
  createJob,
  createJobWithAI,
  getMyJobs,
  getJobs,
  getJobById,
  updateJob,
  deleteJob,
};
