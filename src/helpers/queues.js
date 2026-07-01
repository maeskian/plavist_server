import { Queue } from "bullmq";
import { redisConnection } from "../config/Connection.js";

// One Queue instance per background task type.
// Controllers import these and call .add() to enqueue a job.

export const resumeAnalysisQueue = new Queue("ai-resume-analysis", {
  connection: redisConnection,
});

export const finalAnalysisQueue = new Queue("ai-final-analysis", {
  connection: redisConnection,
});

export const answerScoringQueue = new Queue("ai-answer-scoring", {
  connection: redisConnection,
});

export const mentorAnalysisQueue = new Queue("ai-mentor-analysis", {
  connection: redisConnection,
});

export const emailQueue = new Queue("email", {
  connection: redisConnection,
});

export const talentPoolNotifyQueue = new Queue("talent-pool-notify", {
  connection: redisConnection,
});
