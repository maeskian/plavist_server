// Post-interview feedback submission and admin listing handlers.

import Interview from "../../models/Interview.js";
import Candidate from "../../models/Candidate.js";
import PlatformFeedback from "../../models/PlatformFeedback.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";

const submitInterviewFeedback = async (req, res) => {
  try {
    const { token } = req.params;
    const { message, rating } = req.body;
    const userId = req.user?.id;

    if (!message?.trim()) {
      return sendValidationRes(res, null, "Feedback message is required");
    }

    const interview = await Interview.findOne({ token });
    if (!interview) {
      return sendErrorRes(res, 404, null, "Interview not found");
    }

    const isInterviewFinished =
      interview.status === "completed" ||
      interview.status === "analyzed" ||
      Boolean(interview.completedAt);

    if (!isInterviewFinished) {
      return sendErrorRes(
        res,
        400,
        null,
        "Feedback can only be submitted after interview completion",
      );
    }

    const candidate = userId
      ? await Candidate.findOne({ userId })
      : null;

    const existing = await PlatformFeedback.findOne({
      interviewId: interview._id,
      userId: userId || null,
    });
    if (existing) {
      return sendSuccessRes(res, 200, "Feedback already submitted", {
        feedback: existing,
      });
    }

    const feedback = await PlatformFeedback.create({
      userId: userId || null,
      candidateId: candidate?._id || interview.candidateId || null,
      interviewId: interview._id,
      context: "post_interview",
      rating: rating ? Math.min(5, Math.max(1, Number(rating))) : null,
      message: message.trim(),
      candidateEmail:
        interview.candidateEmail || req.user?.email || "",
      interviewType: interview.interviewType || "",
    });

    sendSuccessRes(res, 201, "Thank you for your feedback", { feedback });
  } catch (error) {
    console.error("[Feedback] submit error:", error);
    sendErrorRes(res, 500, error, "Failed to submit feedback");
  }
};

const getFeedbackAdmin = async (req, res) => {
  try {
    const { page = 1, limit = 20, context } = req.query;
    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 20;
    const skip = (pageNum - 1) * limitNum;

    const filter = {};
    if (context) filter.context = context;

    const [feedback, total] = await Promise.all([
      PlatformFeedback.find(filter)
        .populate("userId", "name email")
        .populate("interviewId", "jobTitle interviewType status")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum),
      PlatformFeedback.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / limitNum);
    sendPaginatedResponse(
      res,
      feedback,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
        hasNextPage: pageNum < totalPages,
        hasPrevPage: pageNum > 1,
      },
      "Feedback fetched successfully",
    );
  } catch (error) {
    sendErrorRes(res, 500, error, "Failed to fetch feedback");
  }
};

export { submitInterviewFeedback, getFeedbackAdmin };
