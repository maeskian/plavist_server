import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";
import Jobs from "../../models/Jobs.js";
import Application from "../../models/Application.js";
import { createQueue } from "../../helpers/createQueue.js";
import { scheduleInterview } from "../interview/Interview.controllers.js";
import Candidate from "../../models/Candidate.js";

const aiResumeAnalysisQueue = createQueue("ai-resume-analysis");

//Controller for applying to a job
const publicApply = async (req, res) => {
  try {
    const { name, email, phone, coverLetter, jobId } = req.body;
    if (!name || !email || !phone || !jobId) {
      return sendValidationRes(
        res,
        null,
        "Name, email, phone, and jobId are required",
      );
    }

    if (!req.file) {
      return sendValidationRes(res, null, "Resume file is required");
    }

    const existingJob = await Jobs.findOne({
      _id: jobId,
      status: "published",
    });
    if (!existingJob) {
      return sendErrorRes(res, 404, null, "Job not found or not published");
    }

    if (
      existingJob.applicationDeadline &&
      new Date(existingJob.applicationDeadline) < new Date()
    ) {
      return sendErrorRes(res, 400, null, "Application deadline has passed");
    }

    const existing = await Application.findOne({
      jobId: existingJob._id,
      applicantEmail: email.toLowerCase(),
    });
    if (existing) {
      return sendErrorRes(
        res,
        409,
        null,
        "You have already applied for this job",
      );
    }

    const newApplication = new Application({
      applicantName: name,
      applicantEmail: email.toLowerCase(),
      applicantPhoneNumber: phone,
      resume: req.file.path,
      coverLetter: coverLetter || "",
      jobId: existingJob._id,
      companyId: existingJob.companyId,
      analysisResume: "pending",
    });

    await newApplication.save();

    await Jobs.findByIdAndUpdate(existingJob._id, {
      $inc: { totalApplicants: 1, views: 1 },
    });

    sendSuccessRes(res, 201, "Application submitted successfully", {
      application: newApplication,
    });

    await aiResumeAnalysisQueue.add("analyze-resume", {
      applicationId: newApplication._id,
      resume: req.file.path,
      jobId: existingJob._id,
    });
  } catch (error) {
    console.error("Error in publicApply controller:", error);
    sendErrorRes(res, 500, error, "Failed to submit application");
  }
};

//Controller for applying to the job for the candidate
const applyToJob = async (req, res) => {
  try {
    const { coverLetter = " ", jobId } = req.body;
    const userId = req.user.id;

    console.log("This is user ID: ", userId);

    const existingCandidate = await Candidate.findOne({ userId }).select(
      "generalInterview talentPoolEligible skillInterviews contactEmail contactPhone",
    );

    if (!existingCandidate) {
      return sendErrorRes(res, 403, null, "No Candiate found");
    }

    if (!existingCandidate.plavistScore < 70) {
      return sendErrorRes(res, 403, null, "Complete your profile first");
    }

    //For Moving on to apply he must pass the general interview and Skill Based Interview
    const hasGeneral = candidate.generalInterview?.status === "passed";
    const hasSkill = candidate.skillInterviews?.some(
      (s) => s.status === "passed",
    );

    if (!hasGeneral || !hasSkill) {
      return sendErrorRes(
        res,
        403,
        null,
        "You must complete your General Interview and at least one Skill Interview before applying to jobs. Check your dashboard.",
      );
    }

    const existingJob = await Jobs.findOne({
      _id: jobId,
      status: "published",
    });
    if (!existingJob) {
      return sendErrorRes(res, 404, null, "Job not found or not published");
    }

    if (
      existingJob.applicationDeadline &&
      new Date(existingJob.applicationDeadline) < new Date()
    ) {
      return sendErrorRes(res, 400, null, "Application deadline has passed");
    }

    // Prevent duplicate apply
    const existing = await Application.findOne({
      jobId: job._id,
      applicantEmail: candidate.contactEmail?.toLowerCase(),
    });
    if (existing) {
      return sendErrorRes(
        res,
        409,
        null,
        "You have already applied for this job",
      );
    }

    const newApplication = await Application.create({
      candidateId: candidate._id,
      applicantName: req.user.name,
      applicantEmail: candidate.contactEmail?.toLowerCase(),
      applicantPhoneNumber: candidate.contactPhone,
      resume: req.file.path,
      coverLetter,
      jobId: job._id,
      companyId: job.companyId,
      analysisResume: "pending",
    });

    await Jobs.findByIdAndUpdate(job._id, { $inc: { totalApplicants: 1 } });

    // Fire resume analysis (non-blocking)
    await aiResumeAnalysisQueue.add("analyze-resume", {
      applicationId: newApplication._id,
      resume: req.file.path,
      jobId: job._id,
    });

    return sendSuccessRes(res, 201, "Application submitted successfully", {
      applicationId: newApplication._id,
    });
  } catch (error) {
    console.error("Error in publicApply controller:", error);
    sendErrorRes(res, 500, error, "Failed to submit application");
  }
};

//Controller for getting all applications - Super Admin
const getAllApplications = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 10,
      search,
      jobId,
      experienceLevel,
      extractedSkills,
      extractedExperience,
      workType,
      analysisResume,
      aiScore,
      jobRelevanceScore,
      jobMatchScore,
      status,
    } = req.query;

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    const filter = {};
    if (search) {
      filter.$or = [
        { applicantName: { $regex: search, $options: "i" } },
        { applicantEmail: { $regex: search, $options: "i" } },
        { "jobId.title": { $regex: search, $options: "i" } },
        { "companyId.name": { $regex: search, $options: "i" } },
      ];
    }
    if (jobId) {
      filter.jobId = jobId;
    }
    if (experienceLevel) {
      filter.experienceLevel = experienceLevel;
    }
    if (extractedSkills) {
      filter.extractedSkills = { $all: extractedSkills.split(",") };
    }
    if (extractedExperience) {
      filter.extractedExperience = extractedExperience;
    }
    if (workType) {
      filter.workType = workType;
    }
    if (analysisResume) {
      filter.analysisResume = analysisResume;
    }
    if (status) {
      filter.status = status;
    }
    if (aiScore) {
      filter["aiResumeToJobAnalysis.aiScore"] = { $gte: Number(aiScore) };
    }
    if (jobRelevanceScore) {
      filter["aiResumeToJobAnalysis.jobRelevanceScore"] = {
        $gte: Number(jobRelevanceScore),
      };
    }
    if (jobMatchScore) {
      filter["aiResumeToJobAnalysis.jobMatchScore"] = {
        $gte: Number(jobMatchScore),
      };
    }

    const applications = await Application.find(filter)
      .populate("jobId", "title")
      .populate("companyId", "name")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum);

    const total = await Application.countDocuments(filter);

    const totalPages = Math.ceil(total / limitNum);
    const hasNextPage = pageNum < totalPages;
    const hasPrevPage = pageNum > 1;

    sendPaginatedResponse(
      res,
      applications,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
        hasNextPage,
        hasPrevPage,
      },
      "Applications fetched successfully",
    );
  } catch (error) {
    console.error("Error in getAllApplications controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch applications");
  }
};

//Controller for getting all company applications
const getAllCompanyApplications = async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      page = 1,
      limit = 10,
      search,
      jobId,
      experienceLevel,
      extractedSkills,
      extractedExperience,
      workType,
      analysisResume,
      aiScore,
      jobRelevanceScore,
      jobMatchScore,
      status,
    } = req.query;

    const existingCompany = await Jobs.findOne({ createdBy: userId });

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    const filter = {};
    if (search) {
      filter.$or = [
        { applicantName: { $regex: search, $options: "i" } },
        { applicantEmail: { $regex: search, $options: "i" } },
        { "jobId.title": { $regex: search, $options: "i" } },
        { "companyId.name": { $regex: search, $options: "i" } },
      ];
    }
    if (experienceLevel) {
      filter.experienceLevel = experienceLevel;
    }
    if (extractedSkills) {
      filter.extractedSkills = { $all: extractedSkills.split(",") };
    }
    if (jobId) {
      filter.jobId = jobId;
    }
    if (extractedExperience) {
      filter.extractedExperience = extractedExperience;
    }
    if (workType) {
      filter.workType = workType;
    }
    if (analysisResume) {
      filter.analysisResume = analysisResume;
    }
    if (aiScore) {
      filter["aiResumeToJobAnalysis.aiScore"] = { $gte: Number(aiScore) };
    }
    if (jobRelevanceScore) {
      filter["aiResumeToJobAnalysis.jobRelevanceScore"] = {
        $gte: Number(jobRelevanceScore),
      };
    }
    if (status) {
      filter.status = status;
    }
    if (jobMatchScore) {
      filter["aiResumeToJobAnalysis.jobMatchScore"] = {
        $gte: Number(jobMatchScore),
      };
    }

    const applications = await Application.find({
      companyId: existingCompany.companyId,
      ...filter,
    })
      .populate("jobId", "title")
      .populate("companyId", "name")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum);

    const total = await Application.countDocuments({
      companyId: existingCompany.companyId,
      ...filter,
    });

    const totalPages = Math.ceil(total / limitNum);
    const hasNextPage = pageNum < totalPages;
    const hasPrevPage = pageNum > 1;

    sendPaginatedResponse(
      res,
      applications,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
        hasNextPage,
        hasPrevPage,
      },
      "Applications fetched successfully",
    );
  } catch (error) {
    console.error("Error in getAllCompanyApplications controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch applications");
  }
};

//Controller for getting my applications
const getJobApplications = async (req, res) => {
  try {
    const { jobId } = req.params;
    const {
      page = 1,
      limit = 10,
      search,
      experienceLevel,
      extractedSkills,
      extractedExperience,
      workType,
      analysisResume,
      aiScore,
      jobRelevanceScore,
      jobMatchScore,
    } = req.query;

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    const filter = { jobId };

    if (search) {
      filter.$or = [
        { applicantName: { $regex: search, $options: "i" } },
        { applicantEmail: { $regex: search, $options: "i" } },
        { "jobId.title": { $regex: search, $options: "i" } },
        { "companyId.name": { $regex: search, $options: "i" } },
      ];
    }
    if (experienceLevel) {
      filter.experienceLevel = experienceLevel;
    }
    if (extractedSkills) {
      filter.extractedSkills = { $all: extractedSkills.split(",") };
    }
    if (extractedExperience) {
      filter.extractedExperience = extractedExperience;
    }
    if (workType) {
      filter.workType = workType;
    }
    if (analysisResume) {
      filter.analysisResume = analysisResume;
    }
    if (aiScore) {
      filter["aiResumeToJobAnalysis.aiScore"] = { $gte: Number(aiScore) };
    }
    if (jobRelevanceScore) {
      filter["aiResumeToJobAnalysis.jobRelevanceScore"] = {
        $gte: Number(jobRelevanceScore),
      };
    }
    if (jobMatchScore) {
      filter["aiResumeToJobAnalysis.jobMatchScore"] = {
        $gte: Number(jobMatchScore),
      };
    }

    const myJobs = await Application.find(filter)
      .populate("jobId", "title")
      .populate("companyId", "name")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum);

    const total = await Application.countDocuments(filter);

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
      "My applications fetched successfully",
    );
  } catch (error) {
    console.error("Error in getJobApplications controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch my applications");
  }
};

//Controller for starting an interview
const getSingleApplication = async (req, res) => {
  try {
    const { applicationId } = req.params;
    if (!applicationId) {
      return sendValidationRes(res, 400, null, "Application ID is required");
    }

    const application = await Application.findById(applicationId)
      .populate(
        "jobId",
        "title description requirements responsibilities department experienceLevel skills workType",
      )
      .populate("companyId", "name description");

    if (!application) {
      return sendErrorRes(res, 404, null, "Application not found");
    }
    sendSuccessRes(res, 200, "Application fetched successfully", application);
  } catch (error) {
    console.error("Error in getSingleApplication controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch application");
  }
};

//Controller for updating an application status
const updateApplicationStatus = async (req, res) => {
  try {
    const userId = req.user.id;
    const { applicationId } = req.params;
    if (!applicationId) {
      return sendValidationRes(res, 400, null, "Application ID is required");
    }

    const { status } = req.body;
    if (!status) {
      return sendValidationRes(res, 400, null, "Status is required");
    }

    const application = await Application.findOneAndUpdate(
      { _id: applicationId },
      { status },
      { new: true },
    );

    if (!application) {
      return sendErrorRes(res, 404, null, "Application not found");
    }

    sendSuccessRes(
      res,
      200,
      "Application status updated successfully",
      application,
    );
  } catch (error) {
    console.error("Error in updateApplicationStatus controller:", error);
    sendErrorRes(res, 500, error, "Failed to update application status");
  }
};

//Controller for deleting an application
const deleteApplication = async (req, res) => {
  try {
    const userId = req.user.id;
    const { applicationId } = req.params;
    if (!applicationId) {
      return sendValidationRes(res, 400, null, "Application ID is required");
    }

    const application = await Application.findOneAndDelete({
      _id: applicationId,
    });
    if (!application) {
      return sendErrorRes(res, 404, null, "Application not found");
    }
    sendSuccessRes(res, 200, "Application deleted successfully");
  } catch (error) {
    console.error("Error in deleteApplication controller:", error);
    sendErrorRes(res, 500, error, "Failed to delete application");
  }
};

//Controller for shortlisting an application - Bulk or Single
const shortlistApplication = async (req, res) => {
  try {
    const userId = req.user.id;
    const { applicationId } = req.params;
    if (!applicationId) {
      return sendValidationRes(res, 400, null, "Application ID is required");
    }

    const application = await Application.findOneAndUpdate(
      { _id: applicationId },
      { status: "shortlisted" },
      { new: true },
    );
    if (!application) {
      return sendErrorRes(
        res,
        404,
        null,
        "Application not found or not authorized",
      );
    }
    const scheduledInterview = await scheduleInterview(applicationId);
    if (!scheduledInterview.success) {
      console.error(
        "Error scheduling interview after shortlisting application:",
        scheduledInterview.error,
      );
    }

    sendSuccessRes(
      res,
      200,
      "Application shortlisted successfully",
      application,
    );

    //
  } catch (error) {
    console.error("Error in shortlistApplication controller:", error);
    sendErrorRes(res, 500, error, "Failed to shortlist application");
  }
};

// ─── Application Stats — Admin (company-scoped) ───
const getApplicationStats = async (req, res) => {
  try {
    const userId = req.user.id;
    const companyJob = await Jobs.findOne({ createdBy: userId });
    if (!companyJob) {
      return sendSuccessRes(res, 200, "No applications yet", {
        total: 0,
        byStatus: [],
        recentApplications: [],
        avgAiScore: 0,
      });
    }
    const companyId = companyJob.companyId;

    const [byStatus, recentApplications, avgScoreAgg] = await Promise.all([
      Application.aggregate([
        { $match: { companyId } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
      Application.find({ companyId })
        .sort({ createdAt: -1 })
        .limit(10)
        .populate("jobId", "title")
        .select(
          "applicantName applicantEmail status createdAt aiResumeToJobAnalysis",
        ),
      Application.aggregate([
        { $match: { companyId, "aiResumeToJobAnalysis.aiScore": { $gt: 0 } } },
        {
          $group: {
            _id: null,
            avgAiScore: { $avg: "$aiResumeToJobAnalysis.aiScore" },
            avgJobMatch: { $avg: "$aiResumeToJobAnalysis.jobMatchScore" },
          },
        },
      ]),
    ]);

    const total = byStatus.reduce((sum, s) => sum + s.count, 0);
    const avgScores = avgScoreAgg[0] || { avgAiScore: 0, avgJobMatch: 0 };

    sendSuccessRes(res, 200, "Application stats fetched successfully", {
      total,
      byStatus,
      recentApplications,
      avgAiScore: Math.round(avgScores.avgAiScore || 0),
      avgJobMatch: Math.round(avgScores.avgJobMatch || 0),
    });
  } catch (error) {
    console.error("Error in getApplicationStats controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch application stats");
  }
};

// ─── Application Stats — Super Admin (platform-wide) ───
const getApplicationStatsAdmin = async (req, res) => {
  try {
    const [byStatus, byCompany, recentApplications, avgScoreAgg] =
      await Promise.all([
        Application.aggregate([
          { $group: { _id: "$status", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
        ]),
        Application.aggregate([
          { $group: { _id: "$companyId", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 10 },
          {
            $lookup: {
              from: "companies",
              localField: "_id",
              foreignField: "_id",
              as: "company",
            },
          },
          {
            $unwind: { path: "$company", preserveNullAndEmptyArrays: true },
          },
          { $project: { companyName: "$company.name", count: 1 } },
        ]),
        Application.find()
          .sort({ createdAt: -1 })
          .limit(10)
          .populate("jobId", "title")
          .populate("companyId", "name")
          .select("applicantName applicantEmail status createdAt"),
        Application.aggregate([
          {
            $match: {
              "aiResumeToJobAnalysis.aiScore": { $gt: 0 },
            },
          },
          {
            $group: {
              _id: null,
              avgAiScore: { $avg: "$aiResumeToJobAnalysis.aiScore" },
              avgJobMatch: { $avg: "$aiResumeToJobAnalysis.jobMatchScore" },
            },
          },
        ]),
      ]);

    const total = byStatus.reduce((sum, s) => sum + s.count, 0);
    const avgScores = avgScoreAgg[0] || { avgAiScore: 0, avgJobMatch: 0 };

    sendSuccessRes(
      res,
      200,
      "Platform application stats fetched successfully",
      {
        total,
        byStatus,
        byCompany,
        recentApplications,
        avgAiScore: Math.round(avgScores.avgAiScore || 0),
        avgJobMatch: Math.round(avgScores.avgJobMatch || 0),
      },
    );
  } catch (error) {
    console.error("Error in getApplicationStatsAdmin controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch platform application stats");
  }
};

export {
  publicApply,
  applyToJob,
  getAllApplications,
  getAllCompanyApplications,
  getJobApplications,
  getSingleApplication,
  updateApplicationStatus,
  deleteApplication,
  shortlistApplication,
  getApplicationStats,
  getApplicationStatsAdmin,
};
