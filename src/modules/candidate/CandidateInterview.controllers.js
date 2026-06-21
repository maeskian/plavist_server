import Candidate from "../../models/Candidate.js";
import Interview from "../../models/Interview.js";
import InterviewConversation from "../../models/InterviewConversation.js";
import { ensureCandidateMentorAnalysis } from "../../helpers/jobProcessors.js";
import { getAnalysisUnlockMeta } from "../../helpers/mentorAnalysis.constants.js";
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
  const { priceInr } = getAnalysisUnlockMeta(interview.interviewType);
  const requiresPayment = priceInr > 0;
  const isUnlocked =
    Boolean(mentor.isUnlocked) ||
    (mentor.status === "ready" && !requiresPayment);

  return {
    status: mentor.status || null,
    isUnlocked,
    requiresPayment,
    unlockPriceInr: priceInr,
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

    let interview = await getOwnedInterview(req.params.id, candidate._id);
    if (!interview) {
      return sendErrorRes(res, 404, null, "Interview not found");
    }

    const mentorStatus = interview.candidateMentorAnalysis?.status;

    // Backfill: completed/analyzed interviews that never got mentor analysis
    if (
      !mentorStatus ||
      mentorStatus === "failed" ||
      (interview.status === "completed" && mentorStatus !== "ready")
    ) {
      const kickedOff = await ensureCandidateMentorAnalysis(interview);
      if (kickedOff) {
        interview = await getOwnedInterview(req.params.id, candidate._id);
        return sendSuccessRes(res, 200, "Mentor analysis is being generated", {
          mentorAnalysis: {
            status: interview?.candidateMentorAnalysis?.status || "pending",
            isUnlocked: false,
            requiresPayment: false,
            unlockPriceInr: null,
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
            : interview.interviewType === "job_specific"
              ? "Mentor analysis is only generated when you do not pass a job interview."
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
