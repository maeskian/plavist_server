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
import { createQueue } from "../../helpers/createQueue.js";
import {
  sendInterviewInviteEmail,
  sendInterviewCompleteEmail,
} from "../../services/mail.service.js";

import InterviewConversation from "../../models/InterviewConversation.js";
import {
  generateInterviewGreeting,
  generateNextInterviewMessage,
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
const aiFinalAnalysisQueue = createQueue("ai-final-analysis-queue");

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
      await sendInterviewInviteEmail({
        to: application.applicantEmail,
        candidateName: application.applicantName,
        jobTitle: job.title,
        companyName,
        interviewUrl,
        scheduledAt,
        jobDescription: job.description,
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
    const askedQuestions = (conversation?.messages || [])
      .filter(
        (message) =>
          message.role === "ai" &&
          (message.type === "question" || message.type === "followup"),
      )
      .map((message, index) => ({
        questionNumber: index + 1,
        type: message.type,
        content: message.content,
        timestamp: message.timestamp,
      }));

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
      askedQuestions,
      messages: conversation?.messages || [],
    });
  } catch (error) {
    console.error("Error in getInterviewDetailsByToken controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch interview details");
  }
};

//Controller for the main conversation endpoint — SINGLE endpoint for the entire interview
//First call: no message needed, AI starts the interview with greeting + first question
//Subsequent calls: candidate sends message, AI evaluates and responds
//This keeps everything on one endpoint for easy WebSocket/WebRTC upgrade later
// const handleInterviewConversation = async (req, res) => {
//   try {
//     const { token } = req.params;
//     const message = req.body?.message;

//     const existingInterview = await Interview.findOne({ token })
//       .populate("jobId", "title description experienceLevel skills")
//       .populate("companyId", "name");

//     if (!existingInterview) {
//       return sendErrorRes(
//         res,
//         404,
//         null,
//         "Interview not found or expired interview link",
//       );
//     }

//     if (existingInterview.status === "completed") {
//       return sendErrorRes(
//         res,
//         410,
//         null,
//         "This interview has already been completed",
//       );
//     }

//     // ── FIRST CALL: Interview not started yet → AI greeting + first question ──
//     if (existingInterview.status === "pending") {
//       existingInterview.status = "in_progress";
//       existingInterview.startedAt = new Date();
//       await existingInterview.save();

//       const aiSettings = await AiSettings.findOne({
//         companyId:
//           existingInterview.companyId._id || existingInterview.companyId,
//       });

//       const job = existingInterview.jobId;

//       const aiGreeting = await generateInterviewGreeting({
//         jobTitle: job.title,
//         jobDescription: job.description,
//         experienceLevel: job.experienceLevel,
//         skills: job.skills,
//         candidateName: existingInterview.candidateName,
//         companyName: existingInterview.companyId?.name || "the company",
//         settings: aiSettings?.interview || null,
//       });

//       const conversation = await InterviewConversation.findOneAndUpdate(
//         { interviewId: existingInterview._id.toString() },
//         {
//           $push: {
//             messages: {
//               role: "ai",
//               content: aiGreeting.content,
//               type: "question",
//             },
//           },
//         },
//         { returnDocument: "after", upsert: true },
//       );

//       existingInterview.questionsAsked = 1;
//       await existingInterview.save();

//       // Generate TTS audio for greeting
//       let greetingAudioBase64 = null;
//       try {
//         const groq = new Groq();
//         const wav = await groq.audio.speech.create({
//           model: "canopylabs/orpheus-v1-english",
//           voice: "autumn",
//           response_format: "wav",
//           input: aiGreeting.content.substring(0, 3000),
//         });
//         const audioBuffer = Buffer.from(await wav.arrayBuffer());
//         greetingAudioBase64 = audioBuffer.toString("base64");
//       } catch (ttsError) {
//         console.error(
//           "[Interview] Greeting TTS failed (non-critical):",
//           ttsError.message,
//         );
//       }

//       return sendSuccessRes(
//         res,
//         200,
//         "Interview started — AI greeting and first question sent",
//         {
//           interviewComplete: false,
//           interviewStatus: "in_progress",
//           timeLimitMinutes: existingInterview.timeLimitMinutes,
//           startedAt: existingInterview.startedAt,
//           aiMessage: aiGreeting.content,
//           questionNumber: aiGreeting.questionNumber,
//           totalPlanned: aiGreeting.totalPlanned,
//           messages: conversation.messages,
//           audio: greetingAudioBase64,
//         },
//       );
//     }

//     // ── RESUME: Already in_progress but no message → return current state ──
//     if (
//       existingInterview.status === "in_progress" &&
//       (!message || !message.trim())
//     ) {
//       const conversation = await InterviewConversation.findOne({
//         interviewId: existingInterview._id.toString(),
//       });

//       return sendSuccessRes(
//         res,
//         200,
//         "Interview in progress — send your answer",
//         {
//           interviewComplete: false,
//           interviewStatus: existingInterview.status,
//           timeLimitMinutes: existingInterview.timeLimitMinutes,
//           startedAt: existingInterview.startedAt,
//           questionsAsked: existingInterview.questionsAsked,
//           messages: conversation?.messages || [],
//         },
//       );
//     }

//     // ── SUBSEQUENT CALLS: Candidate sends answer, AI evaluates + responds ──

//     // Check time limit
//     if (existingInterview.startedAt && existingInterview.timeLimitMinutes) {
//       const elapsed =
//         (Date.now() - new Date(existingInterview.startedAt).getTime()) / 60000;
//       if (elapsed > existingInterview.timeLimitMinutes) {
//         return sendErrorRes(
//           res,
//           410,
//           null,
//           "Interview time limit exceeded. Please end the interview.",
//         );
//       }
//     }

//     // Save candidate message
//     const conversation = await InterviewConversation.findOneAndUpdate(
//       { interviewId: existingInterview._id.toString() },
//       {
//         $push: {
//           messages: {
//             role: "candidate",
//             content: message,
//             type: "answer",
//           },
//         },
//       },
//       { returnDocument: "after", upsert: true },
//     );

//     // Load AI settings
//     const aiSettings = await AiSettings.findOne({
//       companyId: existingInterview.companyId._id || existingInterview.companyId,
//     });

//     const job = existingInterview.jobId;

//     // Ask AI to evaluate and generate next message
//     const aiResponse = await generateNextInterviewMessage({
//       jobTitle: job.title,
//       jobDescription: job.description,
//       experienceLevel: job.experienceLevel,
//       skills: job.skills,
//       candidateName: existingInterview.candidateName,
//       companyName: existingInterview.companyId?.name || "the company",
//       messages: conversation.messages,
//       questionsAsked: existingInterview.questionsAsked,
//       settings: aiSettings?.interview || null,
//     });

//     // If action is next_question, increment questionsAsked
//     if (aiResponse.action === "next_question") {
//       existingInterview.questionsAsked += 1;
//       await existingInterview.save();
//     }

//     // Save AI response to conversation
//     const updatedConversation = await InterviewConversation.findOneAndUpdate(
//       { interviewId: existingInterview._id.toString() },
//       {
//         $push: {
//           messages: {
//             role: "ai",
//             content: aiResponse.content,
//             type: aiResponse.action === "followup" ? "followup" : "question",
//             evaluation: aiResponse.evaluation || null,
//             decision: {
//               action: aiResponse.action,
//               reasoning: `Q${aiResponse.questionNumber} — ${aiResponse.action}`,
//             },
//           },
//         },
//       },
//       { returnDocument: "after" },
//     );

//     // If AI says end, auto-end the interview
//     if (aiResponse.action === "end") {
//       existingInterview.status = "completed";
//       existingInterview.completedAt = new Date();
//       await existingInterview.save();

//       const timeTaken = existingInterview.startedAt
//         ? Math.round(
//             (Date.now() - new Date(existingInterview.startedAt).getTime()) /
//               60000,
//           )
//         : null;

//       // Queue final analysis
//       await aiFinalAnalysisQueue.add("generate-final-analysis", {
//         interviewId: existingInterview._id.toString(),
//       });

//       // Send completion email
//       try {
//         await sendInterviewCompleteEmail({
//           to: existingInterview.candidateEmail,
//           candidateName: existingInterview.candidateName,
//           jobTitle: job.title,
//           companyName: existingInterview.companyId?.name,
//           timeTaken,
//         });
//       } catch (emailError) {
//         console.error(
//           "[Interview] Email send failed (non-critical):",
//           emailError.message,
//         );
//       }

//       return sendSuccessRes(
//         res,
//         200,
//         "Interview completed — analysis in progress",
//         {
//           interviewComplete: true,
//           aiMessage: aiResponse.content,
//           questionsAsked: existingInterview.questionsAsked,
//           timeTaken: existingInterview.startedAt
//             ? Math.round(
//                 (Date.now() - new Date(existingInterview.startedAt).getTime()) /
//                   60000,
//               )
//             : null,
//           messages: updatedConversation.messages,
//         },
//       );
//     }

//     return sendSuccessRes(res, 200, "Answer received — AI responded", {
//       interviewComplete: false,
//       aiMessage: aiResponse.content,
//       action: aiResponse.action,
//       evaluation: aiResponse.evaluation,
//       questionNumber: aiResponse.questionNumber,
//       questionsAsked: existingInterview.questionsAsked,
//       messages: updatedConversation.messages,
//     });
//   } catch (error) {
//     console.error("Error in handleInterviewConversation controller:", error);
//     sendErrorRes(res, 500, error, "Failed to handle interview conversation");
//   }
// };

// Controller for the main conversation endpoint — supports general + job_specific + skill_based
const handleInterviewConversation = async (req, res) => {
  try {
    const { token } = req.params;
    const message = (req.body?.message || "").trim();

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

    const loadCandidateContext = async () => {
      const candidate = await Candidate.findById(
        existingInterview.candidateId,
      ).select("skills experienceLevel workExperience education");
      return {
        skills:
          candidate?.skills || existingInterview.metadata?.skillsCovered || [],
        experienceLevel:
          candidate?.experienceLevel ||
          existingInterview.jobId?.experienceLevel ||
          null,
        workExperience: candidate?.workExperience || [],
        education: candidate?.education || [],
      };
    };

    // ─────────────────────────────────────────────────────────────────────────
    // 1. FIRST MESSAGE → Start the interview (only after greeting succeeds)
    // ─────────────────────────────────────────────────────────────────────────
    const existingConversationDoc = await InterviewConversation.findOne({
      interviewId: existingInterview._id.toString(),
    });
    const hasAiMessages =
      existingConversationDoc?.messages?.some((m) => m.role === "ai") ?? false; //Checcking if we have any message of AI to the user

    //IN case we don't have above AI message we need interview start
    const needsInterviewStart =
      existingInterview.status === "pending" ||
      (existingInterview.status === "in_progress" && !hasAiMessages);

    if (needsInterviewStart) {
      const aiSettings = await AiSettings.findOne({
        companyId:
          existingInterview.companyId?._id || existingInterview.companyId,
      });
      const interviewSettings = getEffectiveInterviewSettings(
        aiSettings?.interview,
      );

      let candidateContext = { skills: [] };
      if (isGeneral || isSkillBased) {
        candidateContext = await loadCandidateContext();
      } else {
        candidateContext = {
          skills: existingInterview.jobId?.skills || [],
          experienceLevel: existingInterview.jobId?.experienceLevel || null,
          workExperience: [],
          education: [],
        };
      }

      let aiGreeting;

      try {
        aiGreeting = await generateInterviewGreeting({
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

        // Force an error manually if the LLM output comes back empty
        if (!aiGreeting?.content?.trim()) {
          throw new Error("EMPTY_LLM_RESPONSE");
        }
      } catch (greetingErr) {
        console.error(
          "[Interview] Greeting generation failed:",
          greetingErr.message,
        );

        // Single, unified database cleanup block
        if (existingInterview.status === "in_progress") {
          existingInterview.status = "pending";
          existingInterview.startedAt = null;
          existingInterview.questionsAsked = 0;
          await existingInterview.save();
        }

        // Determine user-friendly error message based on error type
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

      // Optional TTS via Vertex Gemini (non-blocking, non-critical)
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

    // Save the candidate's answer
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

    const aiSettings = await AiSettings.findOne({
      companyId:
        existingInterview.companyId?._id || existingInterview.companyId,
    });
    const interviewSettings = getEffectiveInterviewSettings(
      aiSettings?.interview,
    );

    let candidateContext = { skills: [] };
    if (isGeneral || isSkillBased) {
      candidateContext = await loadCandidateContext();
    } else {
      candidateContext = {
        skills: existingInterview.jobId?.skills || [],
        experienceLevel: existingInterview.jobId?.experienceLevel || null,
        workExperience: [],
        education: [],
      };
    }

    const convState = parseInterviewState(conversationAfterAnswer.messages);
    const mainQuestionsAsked =
      convState.mainQuestionCount || existingInterview.questionsAsked || 1;

    const aiResponse = await generateNextInterviewMessage({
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
      aiResponse.action === "followup"
        ? mainQuestionsAsked
        : aiResponse.action === "next_question"
          ? aiResponse.questionNumber
          : mainQuestionsAsked;

    const messageType =
      aiResponse.action === "followup"
        ? "followup"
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
            evaluation: aiResponse.evaluation || null,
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

    // Normal continue — candidate must click End Interview to submit
    return sendSuccessRes(res, 200, "Answer received", {
      interviewComplete: false,
      promptEnd: aiResponse.action === "prompt_end",
      interviewType,
      aiMessage: aiResponse.content,
      action: aiResponse.action,
      evaluation: aiResponse.evaluation,
      questionNumber: displayQuestionNumber,
      questionsAsked: existingInterview.questionsAsked,
      messages: updatedConversation.messages,
    });
  } catch (error) {
    console.error("[handleInterviewConversation] Unexpected error:", error);
    return sendErrorRes(res, 500, error, "Failed to process interview message");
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

    // Queue final analysis
    await aiFinalAnalysisQueue.add("generate-final-analysis", {
      interviewId: existingInterview._id.toString(),
    });

    // Send completion email
    try {
      await sendInterviewCompleteEmail({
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
    const existingInterview = await Interview.findOne;
    ({
      candidateId,
      interviewType: "general",
      status: { $in: ["pending", "in_progress"] },
    });
    if (existing) {
      return { alreadyExists: true, token: existing.token };
    }

    //Make new Interview for thie user
    const interview = await Interview.create({
      candidateId,
      candidateEmail: existingCandidate.contactEmail,
      candidatePhone: existingCandidate.contactPhone,
      interviewType: "general",
      status: "pending",
      timeLimitMinutes: 20,
    });

    existingCandidate.generalInterview = {
      interviewId: interview._id,
      status: "not_started",
    };

    await existingCandidate.save();
    return { token: interview.token, interviewId: interview._id };

    try {
      await sendInterviewInviteEmail({
        to: existingCandidate.contactEmail,
        candidateName: existingUser.name,
        interviewUrl,
      });
      console.log(
        `[AutoSchedule] ✅ Interview email sent to ${application.applicantEmail}`,
      );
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
};
