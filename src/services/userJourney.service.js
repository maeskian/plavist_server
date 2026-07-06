import Candidate from "../models/Candidate.js";
import Application from "../models/Application.js";
import Interview from "../models/Interview.js";
import UserActivity from "../models/UserActivity.js";

const STAGES = [
  "registered",
  "email_verified",
  "profile_ready",
  "applied_to_job",
  "job_interview_done",
];

export const computeUserJourney = async (user) => {
  const completedStages = ["registered"];

  if (user.isEmailVerified) {
    completedStages.push("email_verified");
  }

  let currentStage = user.isEmailVerified
    ? "email_verified"
    : "registered";

  const candidate = await Candidate.findOne({ userId: user._id });

  if (candidate) {
    const ready =
      candidate.profileStatus === "PROFILE_READY" ||
      (candidate.profileCompletionPercent ?? 0) >= 90;
    if (ready) {
      completedStages.push("profile_ready");
      currentStage = "profile_ready";
    }
  }

  const applicationCount = await Application.countDocuments({
    candidateId: candidate?._id,
  });
  if (applicationCount > 0) {
    completedStages.push("applied_to_job");
    currentStage = "applied_to_job";
  }

  const jobInterviewDone = await Interview.countDocuments({
    candidateEmail: user.email?.toLowerCase(),
    status: "completed",
    interviewType: "job_specific",
  });
  if (jobInterviewDone > 0) {
    completedStages.push("job_interview_done");
    currentStage = "job_interview_done";
  }

  const uniqueStages = [...new Set(completedStages)];

  return {
    stages: STAGES,
    completedStages: uniqueStages,
    currentStage,
    profileStatus: candidate?.profileStatus || null,
    profileCompletionPercent: candidate?.profileCompletionPercent ?? 0,
    candidateId: candidate?._id || null,
  };
};

export const getLastActivity = async (userId) => {
  return UserActivity.findOne({ userId }).sort({ createdAt: -1 }).lean();
};

export const getLastFailedApi = async (userId) => {
  return UserActivity.findOne({
    userId,
    eventType: "api_call",
    statusCode: { $gte: 400 },
  })
    .sort({ createdAt: -1 })
    .lean();
};
