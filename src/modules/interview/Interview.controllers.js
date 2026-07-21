// Interview lifecycle, stats, TTS, and transcript endpoints.
// Invite/create lives in interviews/InterviewCreate.controller.js (pipeline-aware).
import Interview from "../../models/Interview.js";
import Company from "../../models/Company.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";
import { emailQueue } from "../../helpers/queues.js";

import {
  convertTextToSpeech,
  TTS_OUTPUT_MIME,
} from "../../services/vertexGemini.service.js";
import { buildS3Key, uploadBufferToS3 } from "../../services/s3.service.js";
import InterviewSession from "../../models/InterviewSession.js";
import {
  sessionToConversationMessages,
  migrateLegacySession,
} from "../../utils/interviewSessionMessages.utils.js";
import { toDownloadableUrl } from "../../utils/fileAccess.utils.js";
import { scheduleInterview } from "../interviews/InterviewCreate.controller.js";
import { completeCurrentStage } from "../interviews/completeCurrentStage.js";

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

    const stageOrder = interview.currentStageIndex || 0;
    const session = await InterviewSession.findOne({
      interviewId: interview._id,
      stageOrder,
    });
    if (!session) {
      return sendErrorRes(res, 404, null, "Current stage session not found");
    }

    const folderPath = `interviews/${interview._id}/stage-${stageOrder}`;
    const s3Key = buildS3Key(folderPath, `recording.webm`);

    const uploadResult = await uploadBufferToS3({
      buffer: file.buffer,
      key: s3Key,
      contentType: file.mimetype,
    });

    session.videoUrl = uploadResult.url;
    await session.save();

    return sendSuccessRes(res, 200, "Video uploaded successfully", {
      videoUrl: session.videoUrl,
      stageOrder,
    });
  } catch (error) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return sendErrorRes(res, 413, null, "Video file is too large to upload");
    }
    console.error("Video upload error:", error);
    sendErrorRes(res, 500, error, "Failed to upload video");
  }
};

const endInterview = async (req, res) => {
  try {
    const { token } = req.params;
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

    if (
      existingInterview.status === "completed" ||
      existingInterview.status === "analyzed"
    ) {
      const timeTaken = existingInterview.startedAt
        ? Math.round(
            (Date.now() - new Date(existingInterview.startedAt).getTime()) /
              60000,
          )
        : null;

      return sendSuccessRes(res, 200, "Interview already completed", {
        interviewComplete: true,
        done: true,
        interviewId: existingInterview._id,
        timeTaken,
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

    const result = await completeCurrentStage(existingInterview, {
      turns: clientTranscript,
    });

    const timeTaken = existingInterview.startedAt
      ? Math.round(
          (Date.now() - new Date(existingInterview.startedAt).getTime()) /
            60000,
        )
      : null;

    if (result.done) {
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
    }

    return sendSuccessRes(
      res,
      200,
      result.done
        ? "Interview ended — analysis has been queued"
        : "Stage ended — ready for next stage",
      {
        interviewComplete: result.done,
        done: result.done,
        interviewId: existingInterview._id,
        stageOrder: result.stageOrder,
        nextStage: result.nextStage
          ? {
              type: result.nextStage.type,
              label: result.nextStage.label,
              order: result.nextStage.order,
              durationMinutes: result.nextStage.durationMinutes,
            }
          : null,
        timeTaken,
      },
    );
  } catch (error) {
    console.error("Error in endInterview controller:", error);
    sendErrorRes(res, 500, error, error.message || "Failed to end interview");
  }
};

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

    const interviewDoc = interview.toObject();
    interviewDoc.interviewVideoUrl = await toDownloadableUrl(
      interviewDoc.interviewVideoUrl,
    );

    const sessions = await InterviewSession.find({
      interviewId: interview._id,
    })
      .sort({ stageOrder: 1 })
      .lean();

    interviewDoc.stages = await Promise.all(
      sessions.map(async (session) => {
        const snap = (interview.stagesSnapshot || [])[session.stageOrder];
        return {
          stageOrder: session.stageOrder,
          stageType: session.stageType,
          stageLabel: snap?.label || session.stageType,
          status: session.status,
          durationMinutes: session.durationMinutes,
          videoUrl: await toDownloadableUrl(session.videoUrl),
          aiAnalysis: session.aiAnalysis || null,
          startedAt: session.startedAt,
          completedAt: session.completedAt,
        };
      }),
    );

    sendSuccessRes(res, 200, "Interview details fetched successfully", {
      interview: interviewDoc,
    });
  } catch (error) {
    console.error("Error in getInterviewById controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch interview details");
  }
};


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
    }).select("_id stagesSnapshot");

    if (!interview) {
      return sendErrorRes(res, 404, null, "Interview not found");
    }

    const snapshot = interview.stagesSnapshot || [];

    let sessions = await InterviewSession.find({
      interviewId: interview._id,
    }).sort({ stageOrder: 1 });

    sessions = await Promise.all(
      sessions.map((s) => migrateLegacySession(s)),
    );

    const stages = await Promise.all(
      sessions.map(async (session) => {
        const snap = snapshot[session.stageOrder];
        return {
          stageOrder: session.stageOrder,
          stageType: session.stageType,
          stageLabel: snap?.label || session.stageType,
          status: session.status,
          videoUrl: await toDownloadableUrl(session.videoUrl),
          aiAnalysis: session.aiAnalysis || null,
          turnCount: session.turns?.length || 0,
          transcript: sessionToConversationMessages(session),
        };
      }),
    );

    sendSuccessRes(res, 200, "Interview transcript fetched successfully", {
      interviewId: interview._id,
      stages,
      turnCount: stages.reduce((n, s) => n + s.turnCount, 0),
      transcript: stages.flatMap((s) => s.transcript),
    });
  } catch (error) {
    console.error("Error in getInterviewTranscript controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch interview transcript");
  }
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
};
