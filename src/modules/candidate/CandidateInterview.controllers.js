import Candidate from "../../models/Candidate.js";
import Interview from "../../models/Interview.js";
import InterviewConversation from "../../models/InterviewConversation.js";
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

function formatInterviewListItem(interview) {
  const mentor = interview.candidateMentorAnalysis || {};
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
    mentorAnalysis: {
      status: mentor.status || null,
      isUnlocked: Boolean(mentor.isUnlocked),
      requiresPayment: Boolean(mentor.requiresPayment),
      unlockPriceInr: mentor.unlockPriceInr ?? null,
      hideOutcome: Boolean(mentor.hideOutcome),
    },
    createdAt: interview.createdAt,
  };
}

function sanitizeMentorAnalysisForCandidate(interview) {
  const mentor = interview.candidateMentorAnalysis || {};
  const base = {
    status: mentor.status || null,
    isUnlocked: Boolean(mentor.isUnlocked),
    requiresPayment: Boolean(mentor.requiresPayment),
    unlockPriceInr: mentor.unlockPriceInr ?? null,
    hideOutcome: Boolean(mentor.hideOutcome),
    preview: mentor.preview || { executiveSummary: "", highlights: [] },
  };

  if (mentor.status !== "ready") {
    return base;
  }

  if (mentor.isUnlocked) {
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

    const conversation = await InterviewConversation.findOne({
      interviewId: interview._id,
    }).lean();

    return sendSuccessRes(res, 200, "Interview detail fetched", {
      interview: formatInterviewListItem(interview),
      messages: conversation?.messages || [],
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

    const interview = await getOwnedInterview(req.params.id, candidate._id);
    if (!interview) {
      return sendErrorRes(res, 404, null, "Interview not found");
    }

  if (
      interview.candidateMentorAnalysis?.status === "skipped" ||
      !interview.candidateMentorAnalysis?.status
    ) {
      return sendSuccessRes(res, 200, "No mentor analysis for this interview", {
        mentorAnalysis: { status: "skipped" },
      });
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
