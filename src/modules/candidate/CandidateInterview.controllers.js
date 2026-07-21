// Candidate interview history and mentor analysis handlers.

import Candidate from "../../models/Candidate.js";
import Interview from "../../models/Interview.js";
import InterviewSession from "../../models/InterviewSession.js";
import { sessionToConversationMessages } from "../../utils/interviewSessionMessages.utils.js";
import { ensureCandidateMentorAnalysis } from "../../helpers/jobProcessors.js";
import { isMentorReportIncomplete } from "../../services/AiCandidateMentorAnalysis.service.js";
import {
  sendSuccessRes,
  sendErrorRes,
} from "../../utils/sendResponse.utils.js";

const INTERVIEW_TYPE_LABELS = {
  general: "General Interview",
  skill_based: "Skill Interview",
  job_specific: "Job Interview",
};

async function getCandidateForUser(userId) {
  return Candidate.findOne({ userId });
}

async function getOwnedInterview(interviewId, candidateId) {
  return Interview.findOne({
    _id: interviewId,
    candidateId,
  })
    .populate("jobId", "title")
    .populate("companyId", "name");
}

function computeDurationMinutes(interview) {
  if (!interview.startedAt || !interview.completedAt) return null;
  return Math.round(
    (new Date(interview.completedAt).getTime() -
      new Date(interview.startedAt).getTime()) /
      60000,
  );
}

function resolveMentorAccess(interview) {
  const mentor = interview.candidateMentorAnalysis || {};
  const isUnlocked = mentor.status === "ready" || Boolean(mentor.isUnlocked);

  return {
    status: mentor.status || null,
    isUnlocked,
    requiresPayment: false,
    unlockPriceInr: 0,
    hideOutcome: Boolean(mentor.hideOutcome),
  };
}

function formatInterviewListItem(interview) {
  const mentorAccess = resolveMentorAccess(interview);
  return {
    id: interview._id,
    interviewType: interview.interviewType,
    interviewTypeLabel:
      INTERVIEW_TYPE_LABELS[interview.interviewType] || "Interview",
    jobTitle:
      interview.interviewType === "job_specific"
        ? interview.jobId?.title || "Job Interview"
        : INTERVIEW_TYPE_LABELS[interview.interviewType],
    companyName: interview.companyId?.name || "Plavist",
    status: interview.status,
    questionsAsked: interview.questionsAsked,
    startedAt: interview.startedAt,
    completedAt: interview.completedAt,
    durationMinutes: computeDurationMinutes(interview),
    mentorAnalysis: mentorAccess,
    createdAt: interview.createdAt,
  };
}

function sanitizeMentorAnalysisForCandidate(interview) {
  const mentor = interview.candidateMentorAnalysis || {};
  const access = resolveMentorAccess(interview);
  const base = {
    ...access,
    preview: mentor.preview || { executiveSummary: "", highlights: [] },
  };

  if (mentor.status !== "ready") {
    return base;
  }

  if (access.isUnlocked) {
    return {
      ...base,
      report: mentor.report || {},
      generatedAt: mentor.generatedAt,
    };
  }

  return base;
}

export const listCandidateInterviews = async (req, res) => {
  try {
    const candidate = await getCandidateForUser(req.user.id);
    if (!candidate) {
      return sendErrorRes(res, 404, null, "Candidate profile not found");
    }

    const interviews = await Interview.find({ candidateId: candidate._id })
      .populate("jobId", "title")
      .populate("companyId", "name")
      .sort({ completedAt: -1, createdAt: -1 })
      .lean();

    return sendSuccessRes(res, 200, "Interviews fetched", {
      interviews: interviews.map(formatInterviewListItem),
    });
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to fetch interviews");
  }
};

export const getCandidateInterviewDetail = async (req, res) => {
  try {
    const candidate = await getCandidateForUser(req.user.id);
    if (!candidate) {
      return sendErrorRes(res, 404, null, "Candidate profile not found");
    }

    const interview = await getOwnedInterview(req.params.id, candidate._id);
    if (!interview) {
      return sendErrorRes(res, 404, null, "Interview not found");
    }

    const sessions = await InterviewSession.find({
      interviewId: interview._id,
    })
      .sort({ stageOrder: 1 })
      .lean();

    return sendSuccessRes(res, 200, "Interview detail fetched", {
      interview: formatInterviewListItem(interview),
      stages: sessions.map((session) => ({
        stageOrder: session.stageOrder,
        stageType: session.stageType,
        status: session.status,
        videoUrl: session.videoUrl || null,
        aiAnalysis: session.aiAnalysis || null,
        messages: sessionToConversationMessages(session),
      })),
      messages: sessions.flatMap((s) => sessionToConversationMessages(s)),
    });
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to fetch interview detail");
  }
};

export const getCandidateMentorAnalysis = async (req, res) => {
  try {
    const candidate = await getCandidateForUser(req.user.id);
    if (!candidate) {
      return sendErrorRes(res, 404, null, "Candidate profile not found");
    }

    let interview = await getOwnedInterview(req.params.id, candidate._id);
    if (!interview) {
      return sendErrorRes(res, 404, null, "Interview not found");
    }

    const mentorStatus = interview.candidateMentorAnalysis?.status;
    const readyButIncomplete =
      mentorStatus === "ready" &&
      isMentorReportIncomplete(interview.candidateMentorAnalysis?.report);

    if (
      !mentorStatus ||
      mentorStatus === "failed" ||
      readyButIncomplete ||
      (interview.status === "completed" && mentorStatus !== "ready")
    ) {
      const kickedOff = await ensureCandidateMentorAnalysis(interview);
      if (kickedOff) {
        interview = await getOwnedInterview(req.params.id, candidate._id);
        return sendSuccessRes(res, 200, "Mentor analysis is being generated", {
          mentorAnalysis: {
            status: interview?.candidateMentorAnalysis?.status || "pending",
            isUnlocked: true,
            requiresPayment: false,
            unlockPriceInr: 0,
            hideOutcome: false,
            preview: { executiveSummary: "", highlights: [] },
          },
          interviewType: interview.interviewType,
          jobTitle:
            interview.interviewType === "job_specific"
              ? interview.jobId?.title
              : INTERVIEW_TYPE_LABELS[interview.interviewType],
        });
      }
    }

    if (
      interview.candidateMentorAnalysis?.status === "skipped" ||
      !interview.candidateMentorAnalysis?.status
    ) {
      return sendSuccessRes(res, 200, "No mentor analysis for this interview", {
        mentorAnalysis: { status: "skipped" },
        interviewType: interview.interviewType,
        reason:
          interview.status === "in_progress" || interview.status === "pending"
            ? "Complete the interview first to receive AI mentor feedback."
            : "Analysis was not generated for this interview.",
      });
    }

    const mentor = interview.candidateMentorAnalysis || {};
    const access = resolveMentorAccess(interview);
    const policyPatch = {
      "candidateMentorAnalysis.unlockPriceInr": access.unlockPriceInr,
      "candidateMentorAnalysis.requiresPayment": access.requiresPayment,
    };
    if (
      mentor.status === "ready" &&
      !access.requiresPayment &&
      !mentor.isUnlocked
    ) {
      policyPatch["candidateMentorAnalysis.isUnlocked"] = true;
      interview.candidateMentorAnalysis.isUnlocked = true;
    }
    if (
      mentor.unlockPriceInr !== access.unlockPriceInr ||
      mentor.requiresPayment !== access.requiresPayment ||
      policyPatch["candidateMentorAnalysis.isUnlocked"]
    ) {
      await Interview.findByIdAndUpdate(interview._id, { $set: policyPatch });
      interview.candidateMentorAnalysis.unlockPriceInr = access.unlockPriceInr;
      interview.candidateMentorAnalysis.requiresPayment =
        access.requiresPayment;
    }

    return sendSuccessRes(res, 200, "Mentor analysis fetched", {
      mentorAnalysis: sanitizeMentorAnalysisForCandidate(interview),
      interviewType: interview.interviewType,
      jobTitle:
        interview.interviewType === "job_specific"
          ? interview.jobId?.title
          : INTERVIEW_TYPE_LABELS[interview.interviewType],
    });
  } catch (error) {
    return sendErrorRes(res, 500, error, "Failed to fetch mentor analysis");
  }
};
