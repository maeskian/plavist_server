import Application from "../../models/Application.js";
import Interview from "../../models/Interview.js";
import Company from "../../models/Company.js";
import AiSettings, {
  DEFAULT_INTERVIEW_SETTINGS,
} from "../../models/AiSettings.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";
import {
  finalAnalysisQueue,
  emailQueue,
} from "../../helpers/queues.js";

import {
  convertTextToSpeech,
  TTS_OUTPUT_MIME,
} from "../../services/vertexGemini.service.js";
import { buildS3Key, uploadBufferToS3 } from "../../services/s3.service.js";
import {
  assertCanScheduleInterview,
  incrementInterviewScheduledUsage,
} from "../../services/subscription.service.js";
import InterviewSession from "../../models/InterviewSession.js";
import {
  sessionToConversationMessages,
  migrateLegacySession,
} from "../../utils/interviewSessionMessages.utils.js";

const getEffectiveInterviewSettings = (settings) => ({
  ...DEFAULT_INTERVIEW_SETTINGS,
  ...(settings || {}),
});

const resolveInterviewTypeFromJobCategory = (jobCategory) =>
  jobCategory === "design" ? "verbal" : "coding";

//Controller for scheduling an interview
const scheduleInterview = async (applicationId, options = {}) => {
  try {
    const { scheduledAt, interviewNotes } = options;
    const application = await Application.findById(applicationId)
      .populate("jobId")
      .populate("companyId", "name");

    if (!application) {
      console.error(`[AutoSchedule] Application ${applicationId} not found`);
      return { success: false, error: "Application not found" };
    }

    const job = application.jobId;
    const companyName = application.companyId?.name || "Company";

    const existingInterview = await Interview.findOne({
      applicationId,
      status: { $in: ["pending", "in_progress"] },
    });

    if (existingInterview) {
      console.error(
        `[AutoSchedule] Interview for application ${applicationId} already exists`,
      );
      return {
        success: true,
        alreadyExists: true,
        interviewUrl: `${process.env.FRONTEND_URL || "http://localhost:3000"}/interview/${existingInterview.token}`,
      };
    }

    const quotaCheck = await assertCanScheduleInterview(job.companyId);
    if (!quotaCheck.allowed) {
      return {
        success: false,
        error: quotaCheck.message,
        code: quotaCheck.code,
      };
    }

    // Load AI settings for this company (if any)
    const aiSettings = await AiSettings.findOne({ companyId: job.companyId });
    const timeLimitMinutes = aiSettings?.interview?.timeLimitMinutes || 30;

    const jobCategory = application.type || job.type || "coding";
    const interviewType = resolveInterviewTypeFromJobCategory(jobCategory);

    application.status = "ai_interview_scheduled";
    await application.save();

    const newInterview = await Interview.create({
      applicationId,
      jobId: job._id,
      companyId: job.companyId,
      candidateId: application.candidateId,
      candidateName: application.applicantName,
      candidateEmail: application.applicantEmail,
      candidatePhone: application.applicantPhoneNumber || "",
      interviewType,
      scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
      interviewNotes: interviewNotes || "",
      timeLimitMinutes,
      status: "pending",
    });

    const interviewUrl = `${process.env.FRONTEND_URL || "http://localhost:3000"}/interview/${newInterview.token}`;

    try {
      await emailQueue.add("send-interview-invite", {
        to: application.applicantEmail,
        candidateName: application.applicantName,
        jobTitle: job.title,
        companyName,
        interviewUrl,
        scheduledAt,
        jobDescription: job.description,
      });
    } catch (emailError) {
      console.error(
        `[AutoSchedule] ⚠️ Failed to send email (non-critical): ${emailError.message}`,
      );
    }

    await incrementInterviewScheduledUsage(job.companyId);

    return {
      success: true,
      interviewUrl,
      token: newInterview.token,
      candidateName: application.applicantName,
      candidateEmail: application.applicantEmail,
    };
  } catch (error) {
    console.error("[AutoSchedule] Error:", error);
    return { success: false, error: error.message };
  }
};

//Controller for getting all interviews
const getAllInterviews = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 10,
      search,
      jobId,
      companyId,
      applicationId,
    } = req.query;

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    const filter = {};

    if (search) {
      filter.$or = [
        { candidateEmail: { $regex: search, $options: "i" } },
        { candidateName: { $regex: search, $options: "i" } },
      ];
    }

    if (jobId) {
      filter.jobId = jobId;
    }

    if (companyId) {
      filter.companyId = companyId;
    }

    if (applicationId) {
      filter.applicationId = applicationId;
    }

    const interviews = await Interview.find(filter)
      .populate("companyId", "name")
      .populate("jobId", "title")
      .skip(skip)
      .limit(limitNum)
      .sort({ createdAt: -1 });

    const total = await Interview.countDocuments(filter);

    // Pagination calculations
    const totalPages = Math.ceil(total / limitNum);
    const hasNextPage = pageNum < totalPages;
    const hasPrevPage = pageNum > 1;

    sendPaginatedResponse(
      res,
      interviews,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
        hasNextPage,
        hasPrevPage,
      },
      "Interviews fetched successfully",
    );
  } catch (error) {
    console.error("Error in getAllInterviews controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch interviews");
  }
};

//Controller for getting company interviews
const getCompanyInterviews = async (req, res) => {
  try {
    const userId = req.user.id;
    const existingCompany = await Company.findOne({ createdBy: userId });
    const { page = 1, limit = 10, search, jobId, applicationId } = req.query;

    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    const filter = { companyId: existingCompany._id };

    if (applicationId) {
      filter.applicationId = applicationId;
    }

    if (search) {
      filter.$or = [
        { candidateEmail: { $regex: search, $options: "i" } },
        { candidateName: { $regex: search, $options: "i" } },
      ];
    }

    if (jobId) {
      filter.jobId = jobId;
    }
    const myInterviews = await Interview.find({
      companyId: existingCompany._id,
      ...filter,
    })
      .skip(skip)
      .limit(limitNum)
      .sort({ createdAt: -1 });

    const total = await Interview.countDocuments({
      companyId: existingCompany._id,
      ...filter,
    });

    // Pagination calculations
    const totalPages = Math.ceil(total / limitNum);
    const hasNextPage = pageNum < totalPages;
    const hasPrevPage = pageNum > 1;

    sendPaginatedResponse(
      res,
      myInterviews,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
        hasNextPage,
        hasPrevPage,
      },
      "My interviews fetched successfully",
    );
  } catch (error) {
    console.error("Error in getCompanyInterviews controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch company  interviews");
  }
};

const uploadInterviewVideo = async (req, res) => {
  try {
    const { token } = req.params;
    const file = req.file;

    if (!file) {
      return sendErrorRes(res, 400, null, "No video file received");
    }

    const interview = await Interview.findOne({ token });
    if (!interview) {
      return sendErrorRes(res, 404, null, "Interview not found");
    }

    const folderPath = `interviews/${interview._id}`;
    const s3Key = buildS3Key(folderPath, `recording.webm`);

    const uploadResult = await uploadBufferToS3({
      buffer: file.buffer,
      key: s3Key,
      contentType: file.mimetype,
    });

    interview.interviewVideoUrl = uploadResult.url;
    await interview.save();

    return sendSuccessRes(res, 200, "Video uploaded successfully", {
      videoUrl: interview.interviewVideoUrl,
    });
  } catch (error) {
    // Handle multer-specific errors with a clear message
    if (error.code === "LIMIT_FILE_SIZE") {
      return sendErrorRes(res, 413, null, "Video file is too large to upload");
    }
    console.error("Video upload error:", error);
    sendErrorRes(res, 500, error, "Failed to upload video");
  }
};

//Controller for manually ending an interview (e.g. candidate clicks "End Interview")
const endInterview = async (req, res) => {
  try {
    const { token } = req.params;
    // What: client live transcript (authoritative when WS saves dropped turns).
    const clientTranscript = normalizeClientTranscript(req.body?.transcript);

    const existingInterview = await Interview.findOne({ token })
      .populate("jobId", "title")
      .populate("companyId", "name");

    if (!existingInterview) {
      return sendErrorRes(
        res,
        404,
        null,
        "Interview not found or expired interview link",
      );
    }

    // What: always prefer a longer client transcript. Why: recruiter page needs the full conversation.
    const backfilled = await upsertSessionTranscript(
      existingInterview._id,
      clientTranscript,
    );
    if (backfilled) {
      existingInterview.questionsAsked = clientTranscript.filter(
        (t) => t.role === "ai",
      ).length;
      await existingInterview.save();
    }

    if (
      existingInterview.status === "completed" ||
      existingInterview.status === "analyzed"
    ) {
      // Re-queue analysis when we just recovered a full transcript after a thin session save
      if (backfilled) {
        await finalAnalysisQueue.add("generate-final-analysis", {
          interviewId: existingInterview._id.toString(),
        });
      }

      const timeTaken = existingInterview.startedAt
        ? Math.round(
            (Date.now() - new Date(existingInterview.startedAt).getTime()) /
              60000,
          )
        : null;

      return sendSuccessRes(res, 200, "Interview already completed", {
        interviewComplete: true,
        interviewId: existingInterview._id,
        questionsAsked: existingInterview.questionsAsked,
        timeTaken,
        transcriptBackfilled: backfilled,
      });
    }

    if (existingInterview.status !== "in_progress") {
      return sendErrorRes(
        res,
        400,
        null,
        "Cannot end an interview that has not started",
      );
    }

    existingInterview.status = "completed";
    existingInterview.completedAt = new Date();
    await existingInterview.save();

    const timeTaken = existingInterview.startedAt
      ? Math.round(
          (Date.now() - new Date(existingInterview.startedAt).getTime()) /
            60000,
        )
      : null;

    // What: queue holistic final analysis only. Why: no per-turn /10 scoring.
    await finalAnalysisQueue.add("generate-final-analysis", {
      interviewId: existingInterview._id.toString(),
    });

    // Send completion email
    try {
      await emailQueue.add("send-interview-complete", {
        to: existingInterview.candidateEmail,
        candidateName: existingInterview.candidateName,
        jobTitle: existingInterview.jobId?.title || "the position",
        companyName: existingInterview.companyId?.name,
        timeTaken,
      });
    } catch (emailError) {
      console.error(
        "[EndInterview] Email send failed (non-critical):",
        emailError.message,
      );
    }

    return sendSuccessRes(
      res,
      200,
      "Interview ended — analysis has been queued",
      {
        interviewComplete: true,
        interviewId: existingInterview._id,
        questionsAsked: existingInterview.questionsAsked,
        timeTaken,
      },
    );
  } catch (error) {
    console.error("Error in endInterview controller:", error);
    sendErrorRes(res, 500, error, "Failed to end interview");
  }
};

/** Normalize live UI lines into InterviewSession turn shape. */
function normalizeClientTranscript(transcript) {
  if (!Array.isArray(transcript)) return [];
  return transcript
    .map((row) => {
      const roleRaw = row?.role;
      const role =
        roleRaw === "ai" || roleRaw === "model"
          ? "ai"
          : roleRaw === "candidate" || roleRaw === "user"
            ? "candidate"
            : null;
      const text = String(row?.text || row?.content || "").trim();
      return role && text ? { role, text } : null;
    })
    .filter(Boolean);
}

/**
 * What: replace thin/empty session turns with the full client transcript.
 * Why: overlapping Live saves previously left only the intro turn in Mongo.
 */
async function upsertSessionTranscript(interviewId, turns) {
  if (!turns.length) return false;

  const session = await InterviewSession.findOne({ interviewId });
  const existingLen = session?.turns?.length || 0;
  if (turns.length <= existingLen) return false;

  if (session) {
    await InterviewSession.updateOne(
      { _id: session._id },
      { $set: { turns } },
    );
  } else {
    await InterviewSession.create({
      interviewId,
      turns,
      codeReviewsRemaining: 0,
      activeCodeTask: null,
      codeTasks: [],
      wrapUpSent: true,
    });
  }
  return true;
}

// ─── Interview Stats — Admin (company-scoped) ───
const getInterviewStats = async (req, res) => {
  try {
    const userId = req.user.id;
    const company = await Company.findOne({ createdBy: userId });
    if (!company) {
      return sendSuccessRes(res, 200, "No interviews yet", {
        total: 0,
        byStatus: [],
        recentInterviews: [],
        avgScore: 0,
      });
    }
    const companyId = company._id;

    const [byStatus, recentInterviews, avgScoreAgg] = await Promise.all([
      Interview.aggregate([
        { $match: { companyId } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
      Interview.find({ companyId })
        .sort({ createdAt: -1 })
        .limit(10)
        .populate("jobId", "title")
        .select(
          "candidateName candidateEmail status questionsAsked aiAnalysis.overallScore createdAt completedAt",
        ),
      Interview.aggregate([
        {
          $match: {
            companyId,
            "aiAnalysis.overallScore": { $gt: 0 },
          },
        },
        {
          $group: {
            _id: null,
            avgOverall: { $avg: "$aiAnalysis.overallScore" },
            avgTechnical: { $avg: "$aiAnalysis.technicalScore" },
            avgCommunication: { $avg: "$aiAnalysis.communicationScore" },
          },
        },
      ]),
    ]);

    const total = byStatus.reduce((sum, s) => sum + s.count, 0);
    const avgScores = avgScoreAgg[0] || {
      avgOverall: 0,
      avgTechnical: 0,
      avgCommunication: 0,
    };

    sendSuccessRes(res, 200, "Interview stats fetched successfully", {
      total,
      byStatus,
      recentInterviews,
      avgOverallScore: Math.round(avgScores.avgOverall || 0),
      avgTechnicalScore: Math.round(avgScores.avgTechnical || 0),
      avgCommunicationScore: Math.round(avgScores.avgCommunication || 0),
    });
  } catch (error) {
    console.error("Error in getInterviewStats controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch interview stats");
  }
};

// ─── Interview Stats — Super Admin (platform-wide) ───
const getInterviewStatsAdmin = async (req, res) => {
  try {
    const [byStatus, byCompany, recentInterviews, avgScoreAgg] =
      await Promise.all([
        Interview.aggregate([
          { $group: { _id: "$status", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
        ]),
        Interview.aggregate([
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
        Interview.find()
          .sort({ createdAt: -1 })
          .limit(10)
          .populate("jobId", "title")
          .populate("companyId", "name")
          .select(
            "candidateName candidateEmail status questionsAsked createdAt completedAt",
          ),
        Interview.aggregate([
          { $match: { "aiAnalysis.overallScore": { $gt: 0 } } },
          {
            $group: {
              _id: null,
              avgOverall: { $avg: "$aiAnalysis.overallScore" },
              avgTechnical: { $avg: "$aiAnalysis.technicalScore" },
              avgCommunication: { $avg: "$aiAnalysis.communicationScore" },
            },
          },
        ]),
      ]);

    const total = byStatus.reduce((sum, s) => sum + s.count, 0);
    const avgScores = avgScoreAgg[0] || {
      avgOverall: 0,
      avgTechnical: 0,
      avgCommunication: 0,
    };

    sendSuccessRes(res, 200, "Platform interview stats fetched successfully", {
      total,
      byStatus,
      byCompany,
      recentInterviews,
      avgOverallScore: Math.round(avgScores.avgOverall || 0),
      avgTechnicalScore: Math.round(avgScores.avgTechnical || 0),
      avgCommunicationScore: Math.round(avgScores.avgCommunication || 0),
    });
  } catch (error) {
    console.error("Error in getInterviewStatsAdmin controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch platform interview stats");
  }
};

// Controller to generate TTS audio via Vertex AI (Gemini TTS) and stream to client
const generateTTSAudio = async (req, res) => {
  try {
    const { token } = req.params;
    const { text } = req.body;

    if (!text?.trim()) {
      return sendErrorRes(res, 400, null, "Text is required for TTS");
    }

    const interview = await Interview.findOne({ token });
    if (!interview) {
      return sendErrorRes(res, 404, null, "Interview session not found");
    }

    if (!["in_progress", "pending"].includes(interview.status)) {
      return sendErrorRes(res, 410, null, "This interview session has ended");
    }

    const audioBuffer = await convertTextToSpeech(text);

    res.setHeader("Content-Type", TTS_OUTPUT_MIME);
    res.setHeader("Content-Length", audioBuffer.byteLength);
    res.setHeader("Cache-Control", "no-cache");
    res.send(audioBuffer);
  } catch (error) {
    console.error(
      "Error in generateTTSAudio controller:",
      error?.message || error,
    );
    sendErrorRes(res, 500, error, "Failed to generate TTS audio");
  }
};

// ─── Interview Detail — Admin (company-scoped, by interview ID) ───
const getInterviewById = async (req, res) => {
  try {
    const { interviewId } = req.params;
    const userId = req.user.id;

    const company = await Company.findOne({ createdBy: userId });
    if (!company) {
      return sendErrorRes(res, 403, null, "No company found for this user");
    }

    const interview = await Interview.findOne({
      _id: interviewId,
      companyId: company._id,
    })
      .populate("jobId", "title description experienceLevel skills")
      .populate("companyId", "name")
      .populate("applicationId", "applicantName applicantEmail status");

    if (!interview) {
      return sendErrorRes(res, 404, null, "Interview not found");
    }

    // What: interview metadata only. Why: full transcript comes from dedicated transcript API.
    sendSuccessRes(res, 200, "Interview details fetched successfully", {
      interview,
    });
  } catch (error) {
    console.error("Error in getInterviewById controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch interview details");
  }
};

/**
 * What: load InterviewSession turns for one interview.
 * Why: recruiter UI needs a dedicated transcript endpoint (not bundled in detail).
 */
const getInterviewTranscript = async (req, res) => {
  try {
    const { interviewId } = req.params;
    const userId = req.user.id;

    const company = await Company.findOne({ createdBy: userId });
    if (!company) {
      return sendErrorRes(res, 403, null, "No company found for this user");
    }

    const interview = await Interview.findOne({
      _id: interviewId,
      companyId: company._id,
    }).select("_id");

    if (!interview) {
      return sendErrorRes(res, 404, null, "Interview not found");
    }

    let session = await InterviewSession.findOne({
      interviewId: interview._id,
    });
    if (session) {
      session = await migrateLegacySession(session);
    }

    const transcript = sessionToConversationMessages(session);

    sendSuccessRes(res, 200, "Interview transcript fetched successfully", {
      interviewId: interview._id,
      turnCount: transcript.length,
      transcript,
    });
  } catch (error) {
    console.error("Error in getInterviewTranscript controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch interview transcript");
  }
};

// What: old HTTP code-exec path removed. Why: live interview handles code review via Gemini tools.
const runCode = async (req, res) => {
  return sendErrorRes(
    res,
    410,
    null,
    "Code execution is not available in the live interview flow",
  );
};

const submitCode = async (req, res) => {
  return sendErrorRes(
    res,
    410,
    null,
    "Code submit is not available in the live interview flow",
  );
};

export {
  scheduleInterview,
  getAllInterviews,
  getCompanyInterviews,
  endInterview,
  generateTTSAudio,
  getInterviewStats,
  getInterviewStatsAdmin,
  getInterviewById,
  getInterviewTranscript,
  uploadInterviewVideo,
  runCode,
  submitCode,
};
