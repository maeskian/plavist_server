import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";
import Jobs from "../../models/Jobs.js";
import Application from "../../models/Application.js";
import Interview from "../../models/Interview.js";
import InterviewConversation from "../../models/InterviewConversation.js";
import { scheduleInterview } from "../interview/Interview.controllers.js";
import Candidate from "../../models/Candidate.js";
import { incrementApplicationUsage } from "../../services/subscription.service.js";
import User from "../../models/User.js";
import { getUploadedFileRef } from "../../utils/fileStorage.utils.js";
import {
  enrichApplicationList,
  enrichApplicationDoc,
} from "../../utils/fileAccess.utils.js";
import { resumeAnalysisQueue, emailQueue } from "../../helpers/queues.js";

const applyToJob = async (req, res) => {
  try {
    const { coverLetter = "", jobId } = req.body;
    const userId = req.user.id;
    const user = await User.findById(userId);
    if (!user) {
      return sendErrorRes(res, 403, null, "User not found");
    }
    if (!req.file) {
      return sendValidationRes(res, null, "Resume file is required");
    }

    const candidate = await Candidate.findOne({ userId });
    if (!candidate) {
      return sendErrorRes(res, 403, null, "Candidate profile not found");
    }

    // Gate-keeping: talent pool is the only state allowed to apply
    if (candidate.profileStatus !== "TALENT_POOL_READY") {
      return sendErrorRes(
        res,
        403,
        null,
        "Complete onboarding (profile + general + skill interviews) before applying.",
      );
    }

    const existingJob = await Jobs.findOne({
      _id: jobId,
      status: "published",
    }).populate("companyId", "name");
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
      applicantEmail: candidate.contactEmail?.toLowerCase(),
    }).sort({ updatedAt: -1 });
    if (existing) {
      // Re-apply cooldown (per job):
      // - If they applied before, block re-application for 30 days.
      // - If they were rejected in the job-specific interview, start the 30-day timer from `rejectedAt`.
      // - Otherwise start from `createdAt`.
      const baseDate = existing.rejectedAt || existing.createdAt || new Date();
      const reapplyEligibleAt = new Date(baseDate);
      reapplyEligibleAt.setDate(reapplyEligibleAt.getDate() + 30);

      if (new Date() < reapplyEligibleAt) {
        const daysLeft = Math.ceil(
          (reapplyEligibleAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
        );
        return sendErrorRes(
          res,
          403,
          null,
          `You can re-apply for this job in ${daysLeft} day${
            daysLeft === 1 ? "" : "s"
          }.`,
        );
      }
      // Allowed: continue and create a new application.
    }

    const resumeRef = getUploadedFileRef(req.file);

    const newApplication = await Application.create({
      candidateId: candidate._id,
      applicantName: user.name,
      applicantEmail: candidate.contactEmail?.toLowerCase(),
      applicantPhoneNumber: candidate.contactPhone,
      resume: resumeRef,
      coverLetter,
      jobId: existingJob._id,
      companyId: existingJob.companyId,
      status: "pending",
      analysisResume: "pending",
    });

    await Jobs.findByIdAndUpdate(existingJob._id, {
      $inc: { totalApplicants: 1 },
    });

    // await aiResumeAnalysisQueue.add("analyze-resume", {
    //   applicationId: newApplication._id,
    //   resume: resumeRef,
    //   jobId: existingJob._id,
    // });

    await resumeAnalysisQueue.add(
      "analyze-resume",
      {
        applicationId: newApplication._id,
        resume: resumeRef,
        jobId: existingJob._id,
      },
      { attempts: 3, backoff: { type: "exponential", delay: 30000 } },
    );

    await emailQueue.add("send-application-received", {
      to: candidate.contactEmail,
      candidateName: req.user.name,
      jobTitle: existingJob.title,
      companyName: existingJob.companyId?.name || "the company",
    });

    return sendSuccessRes(res, 201, "Application received", {
      applicationId: newApplication._id,
    });
  } catch (error) {
    console.error("Error in applyToJob:", error);
    return sendErrorRes(res, 500, error, "Failed to submit application");
  }
};

const getApplicationReport = async (req, res) => {
  try {
    const { applicationId } = req.params;
    const application = await Application.findById(applicationId)
      .populate("jobId", "title description")
      .populate("companyId", "name");

    if (!application) {
      return sendErrorRes(res, 404, null, "Application not found");
    }

    const candidate = await Candidate.findOne({ userId: req.user.id });
    if (
      req.user.role === "candidate" &&
      application.candidateId?.toString() !== candidate?._id?.toString()
    ) {
      return sendErrorRes(res, 403, null, "Not authorized to view this report");
    }

    const interview = await Interview.findOne({
      applicationId: application._id,
      interviewType: "job_specific",
    }).sort({ createdAt: -1 });

    let conversation = null;
    if (interview) {
      conversation = await InterviewConversation.findOne({
        interviewId: interview._id,
      });
    }

    return sendSuccessRes(res, 200, "Analysis report", {
      application: {
        id: application._id,
        status: application.status,
        jobTitle: application.jobId?.title,
        companyName: application.companyId?.name,
        resumeAnalysis: application.aiResumeToJobAnalysis,
        finalAnalysis: application.aiFinalInterviewAnalysis,
      },
      interview: interview
        ? {
            overallScore: interview.aiAnalysis?.overallScore,
            technicalScore: interview.aiAnalysis?.technicalScore,
            communicationScore: interview.aiAnalysis?.communicationScore,
            summary: interview.aiAnalysis?.summary,
            strengths: interview.aiAnalysis?.strengths,
            weaknesses: interview.aiAnalysis?.weaknesses,
          }
        : null,
      transcript: conversation?.messages || [],
    });
  } catch (error) {
    console.error("getApplicationReport:", error);
    return sendErrorRes(res, 500, error, "Failed to fetch report");
  }
};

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
      ];
    }
    if (jobId) filter.jobId = jobId;
    if (experienceLevel) filter.experienceLevel = experienceLevel;
    if (extractedSkills)
      filter.extractedSkills = { $all: extractedSkills.split(",") };
    if (extractedExperience) filter.extractedExperience = extractedExperience;
    if (workType) filter.workType = workType;
    if (analysisResume) filter.analysisResume = analysisResume;
    if (status) filter.status = status;
    if (aiScore)
      filter["aiResumeToJobAnalysis.aiScore"] = { $gte: Number(aiScore) };
    if (jobRelevanceScore)
      filter["aiResumeToJobAnalysis.jobRelevanceScore"] = {
        $gte: Number(jobRelevanceScore),
      };
    if (jobMatchScore)
      filter["aiResumeToJobAnalysis.jobMatchScore"] = {
        $gte: Number(jobMatchScore),
      };

    const applications = await Application.find(filter)
      .populate("jobId", "title")
      .populate("companyId", "name")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum);

    const total = await Application.countDocuments(filter);
    const totalPages = Math.ceil(total / limitNum);

    const withResumeUrls = await enrichApplicationList(applications);

    sendPaginatedResponse(
      res,
      withResumeUrls,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
        hasNextPage: pageNum < totalPages,
        hasPrevPage: pageNum > 1,
      },
      "Applications fetched successfully",
    );
  } catch (error) {
    console.error("getAllApplications:", error);
    sendErrorRes(res, 500, error, "Failed to fetch applications");
  }
};

const getAllCompanyApplications = async (req, res) => {
  try {
    const userId = req.user.id;
    const companyJob = await Jobs.findOne({ createdBy: userId });
    if (!companyJob) {
      return sendSuccessRes(res, 200, "No applications yet", { data: [] });
    }

    const {
      page = 1,
      limit = 10,
      search,
      jobId,
      experienceLevel,
      extractedSkills,
      aiScore,
      jobMatchScore,
      status,
    } = req.query;

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;
    const filter = { companyId: companyJob.companyId };

    if (search) {
      filter.$or = [
        { applicantName: { $regex: search, $options: "i" } },
        { applicantEmail: { $regex: search, $options: "i" } },
      ];
    }
    if (jobId) filter.jobId = jobId;
    if (experienceLevel) filter.experienceLevel = experienceLevel;
    if (extractedSkills)
      filter.extractedSkills = { $all: extractedSkills.split(",") };
    if (status) filter.status = status;
    if (aiScore)
      filter["aiResumeToJobAnalysis.aiScore"] = { $gte: Number(aiScore) };
    if (jobMatchScore)
      filter["aiResumeToJobAnalysis.jobMatchScore"] = {
        $gte: Number(jobMatchScore),
      };

    const applications = await Application.find(filter)
      .populate("jobId", "title")
      .populate("candidateId", "plavistScore profileStatus skills")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum);

    const enriched = applications.map((app) => {
      const match = app.aiResumeToJobAnalysis?.jobMatchScore ?? 0;
      const aiScoreVal = app.aiResumeToJobAnalysis?.aiScore ?? 0;
      const profileScore = app.candidateId?.plavistScore ?? 0;
      return {
        ...app.toObject(),
        aiBreakdown: `Matches ${Math.round(match / 10)}/10 — resume ${aiScoreVal}/100, profile strength ${profileScore}/100`,
      };
    });

    const withResumeUrls = await enrichApplicationList(enriched);

    const total = await Application.countDocuments(filter);
    if (req.company?._id && withResumeUrls.length > 0) {
      await incrementApplicationUsage(req.company._id);
    }
    sendPaginatedResponse(
      res,
      withResumeUrls,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
        hasNextPage: pageNum < Math.ceil(total / limitNum),
        hasPrevPage: pageNum > 1,
      },
      "Company applications fetched",
    );
  } catch (error) {
    console.error("getAllCompanyApplications:", error);
    sendErrorRes(res, 500, error, "Failed to fetch applications");
  }
};

const getJobApplications = async (req, res) => {
  try {
    const { jobId } = req.params;
    const {
      page = 1,
      limit = 10,
      search,
      experienceLevel,
      extractedSkills,
      aiScore,
      jobMatchScore,
      status,
    } = req.query;

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;
    const filter = { jobId };

    if (search) {
      filter.$or = [
        { applicantName: { $regex: search, $options: "i" } },
        { applicantEmail: { $regex: search, $options: "i" } },
      ];
    }
    if (experienceLevel) filter.experienceLevel = experienceLevel;
    if (extractedSkills)
      filter.extractedSkills = { $all: extractedSkills.split(",") };
    if (status) filter.status = status;
    if (aiScore)
      filter["aiResumeToJobAnalysis.aiScore"] = { $gte: Number(aiScore) };
    if (jobMatchScore)
      filter["aiResumeToJobAnalysis.jobMatchScore"] = {
        $gte: Number(jobMatchScore),
      };

    const applications = await Application.find(filter)
      .populate("jobId", "title")
      .populate("candidateId", "plavistScore profileStatus skills")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum);

    const enriched = applications.map((app) => {
      const match = app.aiResumeToJobAnalysis?.jobMatchScore ?? 0;
      return {
        ...app.toObject(),
        aiBreakdown: `Matches ${Math.round(match / 10)}/10 — ${app.aiFinalInterviewAnalysis?.summary || "Resume analysis pending"}`,
      };
    });

    const withResumeUrls = await enrichApplicationList(enriched);

    const total = await Application.countDocuments(filter);
    const companyId = applications[0]?.companyId;
    if (companyId) {
      await incrementApplicationUsage(companyId);
    }
    sendPaginatedResponse(
      res,
      withResumeUrls,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
        hasNextPage: pageNum < Math.ceil(total / limitNum),
        hasPrevPage: pageNum > 1,
      },
      "Job applications fetched",
    );
  } catch (error) {
    console.error("getJobApplications:", error);
    sendErrorRes(res, 500, error, "Failed to fetch applications");
  }
};

const getSingleApplication = async (req, res) => {
  try {
    const { applicationId } = req.params;
    const application = await Application.findById(applicationId)
      .populate("jobId", "title description skills experienceLevel")
      .populate("companyId", "name")
      .populate("candidateId", "plavistScore profileStatus skills");

    if (!application) {
      return sendErrorRes(res, 404, null, "Application not found");
    }
    if (application.companyId) {
      await incrementApplicationUsage(application.companyId);
    }
    const withResumeUrl = await enrichApplicationDoc(application);
    sendSuccessRes(res, 200, "Application fetched", withResumeUrl);
  } catch (error) {
    sendErrorRes(res, 500, error, "Failed to fetch application");
  }
};

const updateApplicationStatus = async (req, res) => {
  try {
    const { applicationId } = req.params;
    const { status } = req.body;
    if (!status) {
      return sendValidationRes(res, null, "Status is required");
    }

    const application = await Application.findByIdAndUpdate(
      applicationId,
      { status },
      { new: true },
    );
    if (!application) {
      return sendErrorRes(res, 404, null, "Application not found");
    }
    sendSuccessRes(res, 200, "Status updated", application);
  } catch (error) {
    sendErrorRes(res, 500, error, "Failed to update status");
  }
};

const deleteApplication = async (req, res) => {
  try {
    const { applicationId } = req.params;
    const application = await Application.findByIdAndDelete(applicationId);
    if (!application) {
      return sendErrorRes(res, 404, null, "Application not found");
    }
    sendSuccessRes(res, 200, "Application deleted");
  } catch (error) {
    sendErrorRes(res, 500, error, "Failed to delete application");
  }
};

const shortlistApplication = async (req, res) => {
  try {
    const { applicationId } = req.params;
    const { scheduledAt, interviewNotes } = req.body;

    const application = await Application.findByIdAndUpdate(
      applicationId,
      { status: "shortlisted" },
      { new: true },
    ).populate("jobId");

    if (!application) {
      return sendErrorRes(res, 404, null, "Application not found");
    }

    const scheduled = await scheduleInterview(applicationId, {
      scheduledAt,
      interviewNotes,
    });

    sendSuccessRes(res, 200, "Application shortlisted", {
      application,
      interview: scheduled,
    });
  } catch (error) {
    sendErrorRes(res, 500, error, "Failed to shortlist");
  }
};

/** Candidate's own applications (talent pool members only). */
const getMyApplications = async (req, res) => {
  try {
    const candidate = await Candidate.findOne({ userId: req.user.id });
    if (!candidate) {
      return sendErrorRes(res, 404, null, "Candidate profile not found");
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, parseInt(req.query.limit, 10) || 20);
    const skip = (page - 1) * limit;

    const filter = { candidateId: candidate._id };
    if (req.query.status) filter.status = req.query.status;

    const [applications, total] = await Promise.all([
      Application.find(filter)
        .populate("jobId", "title workType experienceLevel applicationDeadline")
        .populate("companyId", "name logo")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Application.countDocuments(filter),
    ]);

    const withResumeUrls = await enrichApplicationList(applications);

    return sendPaginatedResponse(
      res,
      withResumeUrls,
      { page, limit, total, totalPages: Math.ceil(total / limit) },
      "Your applications",
    );
  } catch (error) {
    console.error("getMyApplications:", error);
    return sendErrorRes(res, 500, error, "Failed to fetch applications");
  }
};

const retryResumeAnalysis = async (req, res) => {
  try {
    const { applicationId } = req.params;
    const application = await Application.findById(applicationId);
    if (!application) {
      return sendErrorRes(res, 404, null, "Application not found");
    }
    if (!application.resume) {
      return sendValidationRes(res, null, "Application has no resume on file");
    }

    await Application.findByIdAndUpdate(applicationId, {
      $set: { analysisResume: "pending" },
    });

    await resumeAnalysisQueue.add(
      "analyze-resume",
      {
        applicationId: application._id,
        resume: application.resume,
        jobId: application.jobId,
      },
      { attempts: 3, backoff: { type: "exponential", delay: 30000 } },
    );

    return sendSuccessRes(res, 200, "Resume analysis re-queued", {
      applicationId: application._id,
      analysisResume: "pending",
    });
  } catch (error) {
    console.error("retryResumeAnalysis:", error);
    return sendErrorRes(res, 500, error, "Failed to retry resume analysis");
  }
};

const getApplicationStats = async (req, res) => {
  try {
    const userId = req.user.id;
    const companyJob = await Jobs.findOne({ createdBy: userId });
    if (!companyJob) {
      return sendSuccessRes(res, 200, "No applications", {
        total: 0,
        byStatus: [],
        avgAiScore: 0,
        avgJobMatch: 0,
      });
    }

    const companyId = companyJob.companyId;

    const [totalAgg, byStatusAgg, averagesAgg] = await Promise.all([
      Application.countDocuments({ companyId }),
      Application.aggregate([
        { $match: { companyId } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      Application.aggregate([
        { $match: { companyId } },
        {
          $group: {
            _id: null,
            avgAiScore: { $avg: "$aiResumeToJobAnalysis.aiScore" },
            avgJobMatch: { $avg: "$aiResumeToJobAnalysis.jobMatchScore" },
          },
        },
      ]),
    ]);

    const averages = averagesAgg[0] || {};

    sendSuccessRes(res, 200, "Stats", {
      total: totalAgg,
      byStatus: byStatusAgg.map((s) => ({ _id: s._id, count: s.count })),
      avgAiScore: Number((averages.avgAiScore || 0).toFixed(2)),
      avgJobMatch: Number((averages.avgJobMatch || 0).toFixed(2)),
    });
  } catch (error) {
    sendErrorRes(res, 500, error, "Failed to fetch stats");
  }
};

const getApplicationStatsAdmin = async (req, res) => {
  try {
    const [totalAgg, byStatusAgg, averagesAgg] = await Promise.all([
      Application.countDocuments(),
      Application.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      Application.aggregate([
        {
          $group: {
            _id: null,
            avgAiScore: { $avg: "$aiResumeToJobAnalysis.aiScore" },
            avgJobMatch: { $avg: "$aiResumeToJobAnalysis.jobMatchScore" },
          },
        },
      ]),
    ]);

    const averages = averagesAgg[0] || {};

    sendSuccessRes(res, 200, "Platform application stats", {
      total: totalAgg,
      byStatus: byStatusAgg.map((s) => ({ _id: s._id, count: s.count })),
      avgAiScore: Number((averages.avgAiScore || 0).toFixed(2)),
      avgJobMatch: Number((averages.avgJobMatch || 0).toFixed(2)),
    });
  } catch (error) {
    sendErrorRes(res, 500, error, "Failed to fetch platform application stats");
  }
};

export {
  applyToJob,
  retryResumeAnalysis,
  getMyApplications,
  getApplicationReport,
  getApplicationStatsAdmin,
  getAllApplications,
  getAllCompanyApplications,
  getJobApplications,
  getSingleApplication,
  updateApplicationStatus,
  deleteApplication,
  shortlistApplication,
  getApplicationStats,
};
