// BullMQ queue instances for resume analysis, final analysis, mentor analysis, and email.
import { Queue } from "bullmq";
import { redisConnection } from "../config/Connection.js";

const defaultQueueOptions = {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 5,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 200 },
  },
};

export const resumeAnalysisQueue = new Queue(
  "ai-resume-analysis",
  defaultQueueOptions,
);

export const finalAnalysisQueue = new Queue(
  "ai-final-analysis",
  defaultQueueOptions,
);

export const mentorAnalysisQueue = new Queue(
  "ai-mentor-analysis",
  defaultQueueOptions,
);

export const emailQueue = new Queue("email", defaultQueueOptions);
