import { Queue } from "bullmq";
import { redisConnection } from "../config/Connection.js";

// Keep Redis small — auto-delete old jobs (stops Upstash-style memory growth)
const defaultQueueOptions = {
  connection: redisConnection,
  defaultJobOptions: {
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

export const answerScoringQueue = new Queue(
  "ai-answer-scoring",
  defaultQueueOptions,
);

export const mentorAnalysisQueue = new Queue(
  "ai-mentor-analysis",
  defaultQueueOptions,
);

export const emailQueue = new Queue("email", defaultQueueOptions);

export const talentPoolNotifyQueue = new Queue(
  "talent-pool-notify",
  defaultQueueOptions,
);
