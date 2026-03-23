import Application from "../../models/Application.js";
import Interview from "../../models/Interview.js";
import Question from "../../models/Question.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";
import nodemailer from "nodemailer";
import { Queue } from "bullmq";

import dotenv from "dotenv";
dotenv.config();

// Redis connection for BullMQ
const connection = { host: "127.0.0.1", port: 6379 };
const aiInterviewerFeedbackQueue = new Queue("ai-interviewer-queue", {
  connection,
});

// Email configuration
const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 465,
  secure: true,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASSWORD,
  },
});

//Controller for scheduling an interview
const scheduleInterview = async (applicationId) => {
  try {
    const application =
      await Application.findById(applicationId).populate("jobId");

    if (!application) {
      console.error(`[AutoSchedule] Application ${applicationId} not found`);
      return { success: false, error: "Application not found" };
    }

    const job = application.jobId;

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
        interviewUrl: `${process.env.BASE_URL || `http://localhost:${process.env.PORT || 5000}`}/ai-interview/${existingInterview.token}`,
      };
    }

    const questionnaire = await Question.findOne({ jobId: job._id }).lean();
    if (!questionnaire || questionnaire.questions.length === 0) {
      console.error(`[AutoSchedule] No questionnaire found for job ${job._id}`);
      return { success: false, error: "No questionnaire found for this job" };
    }

    application.status = "ai_interview_scheduled";
    await application.save();

    const newInterview = await Interview.create({
      applicationId,
      jobId: job._id,
      companyId: job.companyId,
      candidateId: application.candidateId,
      candidateName: application.applicantName,
      candidateEmail: application.applicantEmail,
      candidatePhone: application.applicantPhoneNumber,
      questions: questionnaire.questions.map((q) => ({
        question: q.question,
        difficulty: q.difficulty,
      })),
      status: "pending",
    });

    const interviewUrl = `${process.env.BASE_URL || `http://localhost:${process.env.PORT || 5000}`}/ai-interview/${newInterview.token}`;

    try {
      await transporter.sendMail({
        from: process.env.EMAIL_USER || "whoshriyansh@gmail.com",
        to: application.applicantEmail,
        subject: `AI Interview Invitation - ${job.title}`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #007bff;">🎉 Congratulations! You've been shortlisted</h2>
            <p>Dear ${application.applicantName},</p>
            <p>We're excited to inform you that your application for <strong>${job.title}</strong> has been shortlisted!</p>
            <p>Please complete your AI interview by clicking the button below:</p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${interviewUrl}" 
                 style="display:inline-block;padding:15px 30px;background-color:#007bff;color:#fff;text-decoration:none;border-radius:5px;font-weight:bold;">
                Start AI Interview
              </a>
            </div>
            <p style="color: #666; font-size: 14px;">
              This link will remain active for 7 days. The interview typically takes 15-20 minutes.
            </p>
            <p>Good luck!</p>
          </div>
        `,
      });
      console.log(
        `[AutoSchedule] ✅ Interview email sent to ${application.applicantEmail}`,
      );
    } catch (emailError) {
      console.error(
        `[AutoSchedule] ⚠️ Failed to send email (non-critical): ${emailError.message}`,
      );
    }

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

//Controller for getting my interviews
const getMyInterviews = async (req, res) => {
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

    const filter = { jobId: jobId, companyId: companyId };

    if (applicationId) {
      filter.applicationId = applicationId;
    }

    if (search) {
      filter.$or = [
        { candidateEmail: { $regex: search, $options: "i" } },
        { candidateName: { $regex: search, $options: "i" } },
      ];
    }
    const myInterviews = await Interview.find(filter)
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
    console.error("Error in getMyInterviews controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch my interviews");
  }
};

//Controller for starting an interview
const startInterview = async (req, res) => {
  try {
    const { token } = req.params;
    const existingInterview = await Interview.findOne({ token })
      .populate("jobId", "title description experienceLevel")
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
      existingInterview.status === "analyzed" ||
      existingInterview.status === "completed"
    ) {
      return sendErrorRes(
        res,
        410,
        null,
        "This interview has already been completed",
      );
    }

    if (existingInterview.status === "pending") {
      existingInterview.status = "in_progress";
      existingInterview.startedAt = new Date();
      await existingInterview.save();
    }

    const currentQuestionIndex = existingInterview.currentQuestionIndex || 0;

    if (currentQuestionIndex >= existingInterview.questions.length) {
      return sendSuccessRes(
        res,
        200,
        "All questions have been served. Please submit your final answer.",
        {
          allQuestionsServed: true,
          totalQuestions: existingInterview.questions.length,
          answeredSoFar: existingInterview.answers.length,
        },
      );
    }

    const currentQuestion = existingInterview.questions[currentQuestionIndex];

    return sendSuccessRes(
      res,
      200,
      "Interview started — here is your question",
      {
        question: currentQuestion,
        currentQuestionIndex,
        totalQuestions: existingInterview.questions.length,
        answeredSoFar: existingInterview.answers.length,
        interviewStatus: existingInterview.status,
      },
    );
  } catch (error) {
    console.error("Error in startInterview controller:", error);
    sendErrorRes(res, 500, error, "Failed to start interview");
  }
};

//Controller for submitting an answer
const submitAnswer = async (req, res) => {
  try {
    const { token } = req.params;
    const { answer } = req.body;

    if (!answer || !answer.trim()) {
      return sendErrorRes(res, 400, null, "Answer is required");
    }

    const existingInterview = await Interview.findOne({ token }).populate(
      "jobId",
      "title description experienceLevel",
    );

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
      return sendErrorRes(res, 410, null, "Interview already completed");
    }

    if (existingInterview.status !== "in_progress") {
      return sendErrorRes(
        res,
        400,
        null,
        "Cannot submit answer for an interview that is not in progress",
      );
    }

    const questionIndex = existingInterview.currentQuestionIndex;

    if (questionIndex >= existingInterview.questions.length) {
      return sendErrorRes(res, 400, null, "All questions already answered");
    }

    const questionText = existingInterview.questions[questionIndex]?.question;

    // Save or overwrite the answer
    const existingAnswerIndex = existingInterview.answers.findIndex(
      (a) => a.questionIndex === questionIndex,
    );

    if (existingAnswerIndex !== -1) {
      existingInterview.answers[existingAnswerIndex].answer = answer;
      existingInterview.answers[existingAnswerIndex].answeredAt = new Date();
    } else {
      existingInterview.answers.push({
        questionIndex,
        question: questionText,
        answer,
        answeredAt: new Date(),
      });
    }

    // Advance to next question
    existingInterview.currentQuestionIndex = questionIndex + 1;
    await existingInterview.save();

    // Queue AI feedback for this answer (background — candidate doesn't wait)
    const jobTitle = existingInterview.jobId?.title || "Unknown";
    const experienceLevel =
      existingInterview.jobId?.experienceLevel || "mid-level";

    await aiInterviewerFeedbackQueue.add("generate-feedback", {
      interviewId: existingInterview._id.toString(),
      questionIndex,
      question: questionText,
      answer,
      jobTitle,
      experienceLevel,
    });

    // Check if ALL questions have been answered
    const allAnswered =
      existingInterview.currentQuestionIndex >=
      existingInterview.questions.length;

    if (allAnswered) {
      existingInterview.status = "completed";
      existingInterview.completedAt = new Date();
      await existingInterview.save();

      await aiInterviewerFeedbackQueue.add("generate-full-analysis", {
        interviewId: existingInterview._id.toString(),
        jobTitle,
        experienceLevel,
      });

      return sendSuccessRes(
        res,
        200,
        "Final answer saved — interview complete, analysis in progress",
        { interviewComplete: true },
      );
    }

    // Return next question info
    const nextQuestion =
      existingInterview.questions[existingInterview.currentQuestionIndex];
    return sendSuccessRes(
      res,
      200,
      "Answer saved, feedback is being generated",
      {
        interviewComplete: false,
        nextQuestion,
        currentQuestionIndex: existingInterview.currentQuestionIndex,
        totalQuestions: existingInterview.questions.length,
        answeredSoFar: existingInterview.answers.length,
      },
    );
  } catch (error) {
    console.error("Error in submitAnswer controller:", error);
    sendErrorRes(res, 500, error, "Failed to submit answer");
  }
};

export {
  scheduleInterview,
  getAllInterviews,
  getMyInterviews,
  startInterview,
  submitAnswer,
};
