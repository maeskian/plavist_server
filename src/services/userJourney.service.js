import Candidate from "../models/Candidate.js";
import Application from "../models/Application.js";
import Interview from "../models/Interview.js";
import UserActivity from "../models/UserActivity.js";

const STAGES = [
  "registered",
  "email_verified",
  "profile_complete",
  "general_interview",
  "skill_interview",
  "talent_pool",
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
    if (
      candidate.profileStatus === "PROFILE_COMPLETE" ||
      candidate.profileStatus === "TALENT_POOL_READY"
    ) {
      completedStages.push("profile_complete");
      currentStage = "profile_complete";
    }

    const completed = candidate.completedInterviews || [];
    const hasGeneral = completed.some((i) => i.interviewType === "general");
    const hasSkill = completed.some(
      (i) =>
        i.interviewType === "skill" || i.interviewType === "skill_based",
    );

    if (hasGeneral) {
      completedStages.push("general_interview");
      currentStage = "general_interview";
    }
    if (hasSkill) {
      completedStages.push("skill_interview");
      currentStage = "skill_interview";
    }
    if (candidate.profileStatus === "TALENT_POOL_READY") {
      completedStages.push("talent_pool");
      currentStage = "talent_pool";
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
