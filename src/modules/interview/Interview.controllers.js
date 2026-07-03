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
  answerScoringQueue,
  emailQueue,
} from "../../helpers/queues.js";
import {
  sendInterviewInviteEmail,
  sendInterviewCompleteEmail,
} from "../../services/mail.service.js";

import InterviewConversation from "../../models/InterviewConversation.js";
import {
  generateInterviewerResponse,
  generateInterviewGreeting,
  generateInterviewSession,
} from "../../services/AiInterviewConversation.js";
import {
  convertTextToSpeech,
  TTS_OUTPUT_MIME,
} from "../../services/vertexGemini.service.js";
import { parseInterviewState } from "../../utils/interviewState.utils.js";
import Candidate from "../../models/Candidate.js";
import User from "../../models/User.js";
import { createSkillInterviewForCandidate } from "../../services/createSkillInterview.service.js";
import { restartGeneralInterviewForCandidate } from "../../services/createGeneralInterview.service.js";
import { isRetryCooldownActive } from "../../utils/candidateProfileStatus.utils.js";
import { buildS3Key, uploadBufferToS3 } from "../../services/s3.service.js";
import InterviewSession from "../../models/InterviewSession.js";
import { runTestCase, LANGUAGE_MAP } from "../../services/judge0.service.js";

const getEffectiveInterviewSettings = (settings) => ({
  ...DEFAULT_INTERVIEW_SETTINGS,
  ...(settings || {}),
});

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

    // Load AI settings for this company (if any)
    const aiSettings = await AiSettings.findOne({ companyId: job.companyId });
    const timeLimitMinutes = aiSettings?.interview?.timeLimitMinutes || 30;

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
      interviewType: "job_specific",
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

// Controller for fetching interview details for a candidate-facing token
const getInterviewDetailsByToken = async (req, res) => {
  try {
    const { token } = req.params;

    const existingInterview = await Interview.findOne({ token })
      .populate("jobId", "title description experienceLevel skills")
      .populate("companyId", "name");

    if (!existingInterview) {
      return sendErrorRes(
        res,
        404,
        null,
        "Interview not found or expired interview link",
      );
    }

    // Skill-based interview gate checks
    if (
      existingInterview.interviewType === "skill_based" &&
      existingInterview.candidateId
    ) {
      const cand = await Candidate.findById(existingInterview.candidateId);
      if (cand?.generalInterview?.status !== "passed") {
        return sendErrorRes(
          res,
          403,
          null,
          "Pass the general interview before accessing the skill interview.",
        );
      }
      if (
        cand.generalInterview?.status === "failed" &&
        isRetryCooldownActive(cand.generalInterview?.retryAvailableAt)
      ) {
        return sendErrorRes(
          res,
          403,
          null,
          "General interview retry on cooldown.",
        );
      }
    }

    const [conversation, aiSettings] = await Promise.all([
      InterviewConversation.findOne({
        interviewId: existingInterview._id.toString(),
      }),
      AiSettings.findOne({
        companyId:
          existingInterview.companyId?._id || existingInterview.companyId,
      }),
    ]);

    const interviewSettings = getEffectiveInterviewSettings(
      aiSettings?.interview,
    );

    // ============================
    // NEW: Interview Session Handling
    // ============================
    let interviewSession = await InterviewSession.findOne({
      interviewId: existingInterview._id,
    });

    // Create session if it doesn't exist (first time loading)
    if (!interviewSession) {
      console.log(
        `[Interview] Creating new InterviewSession for ${existingInterview._id}`,
      );

      interviewSession = await generateInterviewSession({
        interviewId: existingInterview._id,
        jobTitle: existingInterview.jobId?.title,
        jobDescription: existingInterview.jobId?.description,
        experienceLevel: existingInterview.jobId?.experienceLevel,
        skills: existingInterview.jobId?.skills || [],
        companyName: existingInterview.companyId?.name || "Plavist",
        settings: interviewSettings,
        interviewType: existingInterview.interviewType || "job_specific",
      });

      console.log("This is the resposen from: ", interviewSession);
    }

    // Calculate time
    const isCompleted =
      existingInterview.status === "completed" ||
      existingInterview.status === "analyzed";

    const elapsedMinutes = existingInterview.startedAt
      ? Math.max(
          0,
          Math.floor(
            (Date.now() - new Date(existingInterview.startedAt).getTime()) /
              60000,
          ),
        )
      : 0;

    const remainingTimeMinutes = existingInterview.startedAt
      ? Math.max(existingInterview.timeLimitMinutes - elapsedMinutes, 0)
      : interviewSettings.timeLimitMinutes;

    // Existing askedQuestions logic
    const askedQuestions = (conversation?.messages || [])
      .filter(
        (message) =>
          message.role === "ai" &&
          (message.type === "question" ||
            message.type === "followup" ||
            message.type === "verbal"),
      )
      .map((message, index) => ({
        questionNumber: index + 1,
        type: message.type,
        content: message.content,
        timestamp: message.timestamp,
      }));

    // const isCompleted =
    //   existingInterview.status === "completed" ||
    //   existingInterview.status === "analyzed";
    // const elapsedMinutes = existingInterview.startedAt
    //   ? Math.max(
    //       0,
    //       Math.floor(
    //         (Date.now() - new Date(existingInterview.startedAt).getTime()) /
    //           60000,
    //       ),
    //     )
    //   : 0;
    // const remainingTimeMinutes = existingInterview.startedAt
    //   ? Math.max(existingInterview.timeLimitMinutes - elapsedMinutes, 0)
    //   : interviewSettings.timeLimitMinutes;

    return sendSuccessRes(res, 200, "Interview details fetched successfully", {
      interview: {
        id: existingInterview._id,
        token: existingInterview.token,
        candidateName: existingInterview.candidateName,
        jobTitle:
          existingInterview.interviewType === "general"
            ? "General Skills Interview"
            : existingInterview.interviewType === "skill_based"
              ? "Skill Assessment Interview"
              : existingInterview.jobId?.title || "Interview",
        interviewType: existingInterview.interviewType || "job_specific",
        companyName: existingInterview.companyId?.name || "Plavist",
        status: existingInterview.status,
        state: existingInterview.status,
        hasStarted: Boolean(existingInterview.startedAt),
        isCompleted,
        isAnalyzed: existingInterview.status === "analyzed",
        questionsAsked: existingInterview.questionsAsked,
        startedAt: existingInterview.startedAt,
        completedAt: existingInterview.completedAt,
        createdAt: existingInterview.createdAt,
      },
      settings: {
        maxQuestions: interviewSettings.maxQuestions,
        timeLimitMinutes: existingInterview.timeLimitMinutes,
        difficulty: interviewSettings.difficulty,
        behaviour: interviewSettings.behaviour,
        followUpEnabled: interviewSettings.followUpEnabled,
        maxFollowUps: interviewSettings.maxFollowUps,
        usingDefaults: !aiSettings,
      },
      progress: {
        elapsedMinutes,
        remainingTimeMinutes,
      },
      session: {
        // ← NEW: Send full session to frontend
        questions: interviewSession.questions,
        currentQuestionId: interviewSession.currentQuestionId,
      },
      askedQuestions,
      messages: conversation?.messages || [],
    });
  } catch (error) {
    console.error("Error in getInterviewDetailsByToken controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch interview details");
  }
};

// Controller for the main conversation endpoint — supports general + job_specific + skill_based
const handleInterviewConversation = async (req, res) => {
  try {
    const { token } = req.params;
    const message = (req.body?.message || "").trim();

    // Added .lean() to make the initial lookup highly responsive
    const existingInterview = await Interview.findOne({ token })
      .populate("jobId", "title description experienceLevel skills")
      .populate("companyId", "name");

    if (!existingInterview) {
      return sendErrorRes(
        res,
        404,
        null,
        "Interview not found or link expired",
      );
    }

    if (["completed", "analyzed"].includes(existingInterview.status)) {
      return sendErrorRes(
        res,
        410,
        null,
        "This interview has already been completed",
      );
    }

    const interviewType = existingInterview.interviewType || "job_specific";
    const isGeneral = interviewType === "general";
    const isSkillBased = interviewType === "skill_based";

    // OPTIMIZATION: Extract cached settings safely (handling empty objects)
    let candidateContext = existingInterview.cachedContext?.candidateContext;
    let interviewSettings = existingInterview.cachedContext?.interviewSettings;

    if (!candidateContext?.skills || !interviewSettings) {
      console.log("[Interview] Building fresh cache...");

      const [aiSettingsDoc, candidate] = await Promise.all([
        AiSettings.findOne({
          companyId:
            existingInterview.companyId?._id || existingInterview.companyId,
        }).lean(),
        isGeneral || isSkillBased
          ? Candidate.findById(existingInterview.candidateId)
              .select("skills experienceLevel workExperience education")
              .lean()
          : Promise.resolve(null),
      ]);

      interviewSettings = getEffectiveInterviewSettings(
        aiSettingsDoc?.interview,
      );

      if (isGeneral || isSkillBased) {
        candidateContext = {
          skills:
            candidate?.skills ||
            existingInterview.metadata?.skillsCovered ||
            [],
          experienceLevel:
            candidate?.experienceLevel ||
            existingInterview.jobId?.experienceLevel ||
            null,
          workExperience: candidate?.workExperience || [],
          education: candidate?.education || [],
        };
      } else {
        candidateContext = {
          skills: existingInterview.jobId?.skills || [],
          experienceLevel: existingInterview.jobId?.experienceLevel || null,
          workExperience: [],
          education: [],
        };
      }

      // Atomic cache update
      await Interview.updateOne(
        { _id: existingInterview._id },
        {
          $set: {
            cachedContext: { candidateContext, interviewSettings },
            // Also cache job data if needed
          },
        },
      );
    }

    // 1. FIRST MESSAGE → Start the interview (only after greeting succeeds)
    const existingConversationDoc = await InterviewConversation.findOne({
      interviewId: existingInterview._id.toString(),
    });
    const hasAiMessages =
      existingConversationDoc?.messages?.some((m) => m.role === "ai") ?? false;

    const needsInterviewStart =
      existingInterview.status === "pending" ||
      (existingInterview.status === "in_progress" && !hasAiMessages);

    if (needsInterviewStart) {
      // REMOVED: Redundant AiSettings query from here
      let aiGreeting;

      try {
        aiGreeting = await generateInterviewGreeting({
          interviewId: existingInterview._id.toString(),
          jobTitle: existingInterview.jobId?.title || null,
          jobDescription: existingInterview.jobId?.description || null,
          experienceLevel:
            candidateContext.experienceLevel ||
            existingInterview.jobId?.experienceLevel ||
            null,
          skills: candidateContext.skills,
          candidateName: existingInterview.candidateName,
          companyName: existingInterview.companyId?.name || "Plavist",
          settings: interviewSettings,
          interviewType,
          candidateContext,
        });

        if (!aiGreeting?.content?.trim()) {
          throw new Error("EMPTY_LLM_RESPONSE");
        }
      } catch (greetingErr) {
        console.error(
          "[Interview] Greeting generation failed:",
          greetingErr.message,
        );

        if (existingInterview.status === "in_progress") {
          existingInterview.status = "pending";
          existingInterview.startedAt = null;
          existingInterview.questionsAsked = 0;
          await existingInterview.save();
        }

        const errorMsg =
          greetingErr.message === "EMPTY_LLM_RESPONSE"
            ? "Interviewer failed to generate a valid response."
            : "Could not start the interview. Please try again in a moment.";

        return sendErrorRes(res, 503, greetingErr, errorMsg);
      }

      existingInterview.status = "in_progress";
      existingInterview.startedAt = new Date();
      existingInterview.questionsAsked = 1;
      await existingInterview.save();

      const conversation = await InterviewConversation.findOneAndUpdate(
        { interviewId: existingInterview._id.toString() },
        {
          $setOnInsert: { interviewId: existingInterview._id.toString() },
          $push: {
            messages: {
              role: "ai",
              content: aiGreeting.content,
              type: "question",
            },
          },
        },
        { returnDocument: "after", upsert: true },
      );

      let greetingAudioBase64 = null;
      try {
        const audioBuffer = await convertTextToSpeech(aiGreeting.content || "");
        greetingAudioBase64 = audioBuffer.toString("base64");
      } catch (ttsErr) {
        console.error("[Interview] TTS failed (non-critical):", ttsErr.message);
      }

      return sendSuccessRes(res, 200, "Interview started", {
        interviewComplete: false,
        interviewStatus: "in_progress",
        interviewType,
        timeLimitMinutes: existingInterview.timeLimitMinutes,
        startedAt: existingInterview.startedAt,
        aiMessage: aiGreeting.content,
        questionNumber: aiGreeting.questionNumber || 1,
        totalPlanned: aiGreeting.totalPlanned || 5,
        messages: conversation.messages,
        audio: greetingAudioBase64,
      });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 2. RESUME (candidate opened the page again, no new message)
    // ─────────────────────────────────────────────────────────────────────────
    if (existingInterview.status === "in_progress" && !message) {
      const conversation = await InterviewConversation.findOne({
        interviewId: existingInterview._id.toString(),
      });

      return sendSuccessRes(res, 200, "Interview in progress", {
        interviewComplete: false,
        interviewStatus: existingInterview.status,
        interviewType,
        timeLimitMinutes: existingInterview.timeLimitMinutes,
        startedAt: existingInterview.startedAt,
        questionsAsked: existingInterview.questionsAsked,
        messages: conversation?.messages || [],
      });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 3. CANDIDATE SENT AN ANSWER → process it
    // ─────────────────────────────────────────────────────────────────────────
    if (existingInterview.startedAt && existingInterview.timeLimitMinutes) {
      const elapsedMin =
        (Date.now() - new Date(existingInterview.startedAt).getTime()) / 60000;
      if (elapsedMin > existingInterview.timeLimitMinutes) {
        return sendErrorRes(res, 410, null, "Interview time limit exceeded");
      }
    }

    if (!message) {
      return sendErrorRes(res, 400, null, "Message cannot be empty");
    }

    const conversationAfterAnswer =
      await InterviewConversation.findOneAndUpdate(
        { interviewId: existingInterview._id.toString() },
        {
          $push: {
            messages: { role: "candidate", content: message, type: "answer" },
          },
        },
        { returnDocument: "after", upsert: true },
      );

    // REMOVED: Redundant AiSettings query from here

    const convState = parseInterviewState(conversationAfterAnswer.messages);
    const mainQuestionsAsked =
      existingInterview.questionsAsked || convState.mainQuestionCount || 1;

    const aiResponse = await generateInterviewerResponse({
      interviewId: existingInterview._id.toString(),
      jobTitle: existingInterview.jobId?.title || null,
      jobDescription: existingInterview.jobId?.description || null,
      experienceLevel:
        candidateContext.experienceLevel ||
        existingInterview.jobId?.experienceLevel ||
        null,
      skills: candidateContext.skills,
      candidateName: existingInterview.candidateName,
      companyName: existingInterview.companyId?.name || "Plavist",
      messages: conversationAfterAnswer.messages,
      questionsAsked: mainQuestionsAsked,
      settings: interviewSettings,
      interviewType,
      candidateContext,
    });

    if (aiResponse.action === "next_question") {
      existingInterview.questionsAsked = aiResponse.questionNumber;
      await existingInterview.save();
    }

    const displayQuestionNumber =
      aiResponse.action === "followup" || aiResponse.action === "repeat"
        ? mainQuestionsAsked
        : aiResponse.action === "next_question"
          ? aiResponse.questionNumber
          : mainQuestionsAsked;

    const messageType =
      aiResponse.action === "followup"
        ? "followup"
        : aiResponse.action === "repeat"
          ? "question"
          : aiResponse.action === "prompt_end"
            ? "feedback"
            : "question";

    const updatedConversation = await InterviewConversation.findOneAndUpdate(
      { interviewId: existingInterview._id.toString() },
      {
        $push: {
          messages: {
            role: "ai",
            content: aiResponse.content,
            type: messageType,
            decision: {
              action: aiResponse.action,
              reasoning:
                aiResponse.decisionReason ||
                `Q${displayQuestionNumber} — ${aiResponse.action}`,
            },
          },
        },
      },
      { returnDocument: "after" },
    );

    return sendSuccessRes(res, 200, "Answer received", {
      interviewComplete: false,
      promptEnd: aiResponse.action === "prompt_end",
      interviewType,
      aiMessage: aiResponse.content,
      action: aiResponse.action,
      questionNumber: displayQuestionNumber,
      questionsAsked: existingInterview.questionsAsked,
      questionType: aiResponse.questionType || "verbal",
      codingQuestion: aiResponse.codingQuestion || null,
      messages: updatedConversation.messages,
    });
  } catch (error) {
    console.error("[handleInterviewConversation] Unexpected error:", error);
    return sendErrorRes(res, 500, error, "Failed to process interview message");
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
        interviewId: existingInterview._id,
        questionsAsked: existingInterview.questionsAsked,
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

    existingInterview.status = "completed";
    existingInterview.completedAt = new Date();
    await existingInterview.save();

    const timeTaken = existingInterview.startedAt
      ? Math.round(
          (Date.now() - new Date(existingInterview.startedAt).getTime()) /
            60000,
        )
      : null;

    //TODO:
    //Queue evaluating Answers
    await answerScoringQueue.add("generate-answers-score", {
      interviewId: existingInterview._id.toString(),
    });
    // Queue final analysis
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

    const conversation = await InterviewConversation.findOne({
      interviewId: interview._id.toString(),
    });

    sendSuccessRes(res, 200, "Interview details fetched successfully", {
      interview,
      conversation: conversation?.messages || [],
    });
  } catch (error) {
    console.error("Error in getInterviewById controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch interview details");
  }
};

// ----- Generate General Interview for the Candiate who Sign Up -------
const createGeneralInterviewForCandidate = async (candidateId) => {
  try {
    const existingCandidate = await Candidate.findOne({ candidateId });
    if (!existingCandidate) {
      sendErrorRes(res, 401, null, "No Candidate Found");
    }

    const existingUser = await User.findOne(existingCandidate.userId);
    if (!existingUser) {
      sendErrorRes(res, 401, null, "No User Found");
    }

    //Find if general Interview has been created for the user
    const existingInterview = await Interview.findOne({
      candidateId,
      interviewType: "general",
      status: { $in: ["pending", "in_progress"] },
    });
    if (existingInterview) {
      return { alreadyExists: true, token: existing.token };
    }

    //Make new Interview for thie user
    const interview = await Interview.create({
      candidateId,
      candidateEmail: existingCandidate.contactEmail,
      candidatePhone: existingCandidate.contactPhone,
      candidateName: existingUser.name,
      interviewType: "general",
      status: "pending",
      timeLimitMinutes: 20,
    });

    existingCandidate.generalInterview = {
      interviewId: interview._id,
      status: "not_started",
    };

    await existingCandidate.save();

    const interviewUrl = `${process.env.FRONTEND_URL || "http://localhost:3000"}/interview/${interview.token}`;

    try {
      await emailQueue.add("send-interview-invite", {
        to: existingCandidate.contactEmail,
        candidateName: existingUser.name,
        interviewUrl,
      });
    } catch (emailError) {
      console.error(
        `[AutoSchedule] ⚠️ Failed to send email (non-critical): ${emailError.message}`,
      );
    }
  } catch (error) {
    console.log("Failed to create General Interview:", error);
    sendErrorRes(res, 500, error, "Failed to generate General Interview");
  }
};

const startSkillInterview = async (req, res) => {
  try {
    const candidate = await Candidate.findOne({ userId: req.user.id });
    if (!candidate) {
      return sendErrorRes(res, 404, null, "Candidate profile not found");
    }

    const result = await createSkillInterviewForCandidate(candidate._id);
    return sendSuccessRes(res, 201, "Skill interview ready", result);
  } catch (error) {
    return sendErrorRes(
      res,
      400,
      error,
      error.message || "Cannot start skill interview",
    );
  }
};

//The work of this is to call the  restartGeneralInterviewForCandidate which can initialise the values in the candiate schema
const startGeneralInterview = async (req, res) => {
  try {
    const candidate = await Candidate.findOne({ userId: req.user.id });
    if (!candidate) {
      return sendErrorRes(res, 404, null, "Candidate profile not found");
    }

    const result = await restartGeneralInterviewForCandidate(candidate._id);
    return sendSuccessRes(res, 201, "General interview ready", result);
  } catch (error) {
    return sendErrorRes(
      res,
      400,
      error,
      error.message || "Cannot start general interview",
    );
  }
};

// ─── POST /interview/code/run/:token ─────────────────────────────────────────
const runCode = async (req, res) => {
  try {
    const { token } = req.params;
    const { language, code, questionId } = req.body;

    if (!language || !code || !questionId) {
      return sendErrorRes(
        res,
        400,
        null,
        "language, code, and questionId are required",
      );
    }

    const interview = await Interview.findOne({ token });
    if (!interview) return sendErrorRes(res, 404, null, "Interview not found");

    if (["completed", "analyzed"].includes(interview.status)) {
      return sendErrorRes(
        res,
        410,
        null,
        "This interview has already been completed",
      );
    }

    const session = await InterviewSession.findOne({
      interviewId: interview._id,
    });
    const question = session?.questions?.find(
      (q) => q.questionId === questionId,
    );

    if (!question)
      return sendErrorRes(res, 404, null, "Question not found in session");
    if (!question.testCases?.length) {
      return sendErrorRes(res, 400, null, "This question has no test cases");
    }

    const languageId = LANGUAGE_MAP[language.toLowerCase()] ?? 63;

    const results = await Promise.all(
      question.testCases.map((tc) => runTestCase(code, languageId, tc)),
    );

    return sendSuccessRes(res, 200, "Code executed", { results });
  } catch (error) {
    console.error("[runCode] Error:", error.message);
    return sendErrorRes(res, 500, error, "Failed to run code");
  }
};

// ─── POST /interview/code/submit/:token ──────────────────────────────────────
const submitCode = async (req, res) => {
  try {
    const { token } = req.params;
    const { language, code, questionId } = req.body;

    if (!language || !code || !questionId) {
      return sendErrorRes(
        res,
        400,
        null,
        "language, code, and questionId are required",
      );
    }

    const interview = await Interview.findOne({ token })
      .populate("jobId", "title description experienceLevel skills")
      .populate("companyId", "name");

    if (!interview) return sendErrorRes(res, 404, null, "Interview not found");

    if (["completed", "analyzed"].includes(interview.status)) {
      return sendErrorRes(
        res,
        410,
        null,
        "This interview has already been completed",
      );
    }

    const session = await InterviewSession.findOne({
      interviewId: interview._id,
    });
    const question = session?.questions?.find(
      (q) => q.questionId === questionId,
    );

    if (!question)
      return sendErrorRes(res, 404, null, "Question not found in session");

    const languageId = LANGUAGE_MAP[language.toLowerCase()] ?? 63;

    const results = await Promise.all(
      (question.testCases ?? []).map((tc) => runTestCase(code, languageId, tc)),
    );

    const passedCount = results.filter((r) => r.passed).length;
    const total = results.length;

    // Save submission to DB
    await InterviewSession.updateOne(
      { interviewId: interview._id, "questions.questionId": questionId },
      {
        $set: {
          "questions.$.currentCandidateCode": code,
          "questions.$.status": "submitted",
          "questions.$.completedAt": new Date(),
        },
      },
    );

    // Build a summary for the AI to continue the conversation
    const codeSummary = `Candidate submitted code for: ${question.questionText}
Language: ${language}
Test results: ${passedCount}/${total} passed
Code:
\`\`\`${language}
${code}
\`\`\``;

    // Reuse the existing conversation handler logic
    const existingConversation = await InterviewConversation.findOneAndUpdate(
      { interviewId: interview._id.toString() },
      {
        $push: {
          messages: { role: "candidate", content: codeSummary, type: "answer" },
        },
      },
      { returnDocument: "after", upsert: true },
    );

    let candidateContext = interview.cachedContext?.candidateContext;
    let interviewSettings = interview.cachedContext?.interviewSettings;

    if (!candidateContext || !interviewSettings) {
      const aiSettingsDoc = await AiSettings.findOne({
        companyId: interview.companyId?._id || interview.companyId,
      }).lean();
      interviewSettings = getEffectiveInterviewSettings(
        aiSettingsDoc?.interview,
      );
      candidateContext = {
        skills: interview.jobId?.skills || [],
        experienceLevel: interview.jobId?.experienceLevel || null,
        workExperience: [],
        education: [],
      };
    }

    const convState = parseInterviewState(existingConversation.messages);
    const mainQuestionsAsked =
      convState.mainQuestionCount || interview.questionsAsked || 1;

    const aiResponse = await generateInterviewerResponse({
      interviewId: interview._id.toString(),
      jobTitle: interview.jobId?.title || null,
      jobDescription: interview.jobId?.description || null,
      experienceLevel:
        candidateContext.experienceLevel ||
        interview.jobId?.experienceLevel ||
        null,
      skills: candidateContext.skills,
      candidateName: interview.candidateName,
      companyName: interview.companyId?.name || "Plavist",
      messages: existingConversation.messages,
      questionsAsked: mainQuestionsAsked,
      settings: interviewSettings,
      interviewType: interview.interviewType || "job_specific",
      candidateContext,
    });

    if (aiResponse.action === "next_question") {
      interview.questionsAsked = aiResponse.questionNumber;
      await interview.save();
    }

    const messageType =
      aiResponse.action === "followup"
        ? "followup"
        : aiResponse.action === "prompt_end"
          ? "feedback"
          : "question";

    await InterviewConversation.findOneAndUpdate(
      { interviewId: interview._id.toString() },
      {
        $push: {
          messages: {
            role: "ai",
            content: aiResponse.content,
            type: messageType,
            decision: { action: aiResponse.action },
          },
        },
      },
    );

    return sendSuccessRes(res, 200, "Code submitted", {
      results,
      passedCount,
      total,
      aiMessage: aiResponse.content,
      action: aiResponse.action,
      questionsAsked: interview.questionsAsked,
      questionType: aiResponse.questionType || "verbal",
      promptEnd: aiResponse.action === "prompt_end",
      evaluation: aiResponse.evaluation || null,
    });
  } catch (error) {
    console.error("[submitCode] Error:", error.message);
    return sendErrorRes(res, 500, error, "Failed to submit code");
  }
};

export {
  scheduleInterview,
  startSkillInterview,
  startGeneralInterview,
  getAllInterviews,
  getCompanyInterviews,
  getInterviewDetailsByToken,
  handleInterviewConversation,
  endInterview,
  generateTTSAudio,
  getInterviewStats,
  getInterviewStatsAdmin,
  getInterviewById,
  uploadInterviewVideo,
  createGeneralInterviewForCandidate,
  runCode,
  submitCode,
};
