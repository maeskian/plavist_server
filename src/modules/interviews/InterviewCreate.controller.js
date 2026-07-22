// Create an Interview from a published job pipeline (extends invite/schedule flow).
import Application from "../../models/Application.js";
import Interview from "../../models/Interview.js";
import InterviewPipeline from "../../models/InterviewPipeline.js";
import InterviewSession from "../../models/InterviewSession.js";
import { emailQueue } from "../../helpers/queues.js";
import {
  assertCanScheduleInterview,
  incrementInterviewScheduledUsage,
} from "../../services/subscription.service.js";
import {
  sendSuccessRes,
  sendErrorRes,
} from "../../utils/sendResponse.utils.js";

export const scheduleInterview = async (applicationId, options = {}) => {
  const { scheduledAt, interviewNotes } = options;
  const application = await Application.findById(applicationId)
    .populate("jobId")
    .populate("companyId", "name");
  if (!application) return { success: false, error: "Application not found" };

  const job = application.jobId;
  const existing = await Interview.findOne({
    applicationId,
    status: { $in: ["pending", "in_progress"] },
  });
  if (existing) {
    return {
      success: true,
      alreadyExists: true,
      interviewUrl: `${process.env.FRONTEND_URL || "http://localhost:3000"}/interview/${existing.token}`,
    };
  }

  const quota = await assertCanScheduleInterview(job.companyId);
  if (!quota.allowed)
    return { success: false, error: quota.message, code: quota.code };

  const pipeline = await InterviewPipeline.findOne({
    jobId: job._id,
    status: "published",
  });
  if (!pipeline?.stages?.length)
    return {
      success: false,
      error: "Job must have a published interview pipeline",
      code: "PIPELINE_NOT_PUBLISHED",
    };

  application.status = "ai_interview_scheduled";
  await application.save();

  const stagesSnapshot = pipeline.stages;
  const interview = await Interview.create({
    applicationId,
    jobId: job._id,
    companyId: job.companyId,
    candidateId: application.candidateId,
    pipelineId: pipeline._id,
    candidateName: application.applicantName,
    candidateEmail: application.applicantEmail,
    candidatePhone: application.applicantPhoneNumber || "",
    stagesSnapshot,
    currentStageIndex: 0,
    scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
    interviewNotes: interviewNotes || "",
    status: "pending",
  });

  const first = stagesSnapshot[0];
  // Upsert so a retry / race never hits duplicate key on (interviewId, stageOrder)
  await InterviewSession.findOneAndUpdate(
    { interviewId: interview._id, stageOrder: 0 },
    {
      $setOnInsert: {
        interviewId: interview._id,
        stageOrder: 0,
        stageType: first.type,
        stageConfig: first.config || {},
        durationMinutes: first.durationMinutes,
        status: "pending",
        codeReviewsRemaining:
          first.type === "code_review_round"
            ? (first.config?.reviewCount ?? 2)
            : 0,
      },
    },
    { upsert: true },
  );

  const interviewUrl = `${process.env.FRONTEND_URL || "http://localhost:3000"}/interview/${interview.token}`;
  try {
    await emailQueue.add("send-interview-invite", {
      to: application.applicantEmail,
      candidateName: application.applicantName,
      jobTitle: job.title,
      companyName: application.companyId?.name || "Company",
      interviewUrl,
      scheduledAt,
      jobDescription: job.description,
    });
  } catch (e) {
    console.error("[InterviewCreate] Email failed (non-critical):", e.message);
  }

  await incrementInterviewScheduledUsage(job.companyId);
  return {
    success: true,
    interviewUrl,
    token: interview.token,
    candidateName: application.applicantName,
    candidateEmail: application.applicantEmail,
  };
};

export const createInterview = async (req, res) => {
  try {
    const { applicationId, scheduledAt, interviewNotes } = req.body;
    if (!applicationId)
      return sendErrorRes(res, 400, null, "applicationId is required");
    const result = await scheduleInterview(applicationId, {
      scheduledAt,
      interviewNotes,
    });
    if (!result.success)
      return sendErrorRes(
        res,
        403,
        { code: result.code || "INTERVIEW_SCHEDULE_FAILED" },
        result.error,
      );
    return sendSuccessRes(res, 201, "Interview created", { interview: result });
  } catch (error) {
    console.error("Error in createInterview:", error);
    return sendErrorRes(res, 500, error, "Failed to create interview");
  }
};
