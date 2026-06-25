import {
  processResumeAnalysis,
  processFinalAnalysis,
  processCandidateMentorAnalysis,
} from "./jobProcessors.js";

/**
 * Job processor registry — maps queue names to their handler functions.
 * When queue.add(jobName, data) is called, the data is passed directly
 * to the registered processor (fire-and-forget).
 */
const processors = {
  "ai-resume-analysis": async (data) => {
    await processResumeAnalysis(data);
  },
  "ai-final-analysis-queue": async (data) => {
    await processFinalAnalysis(data);
  },
  "ai-interview-answer-analysis": async (data) => {
    await processScoringAnalysis(data);
  },
  "ai-candidate-mentor-analysis-queue": async (data) => {
    await processCandidateMentorAnalysis(data);
  },
};

/**
 * Creates an inline queue that processes jobs directly instead of BullMQ.
 * On Vercel serverless, persistent worker processes cannot run, so jobs
 * are executed asynchronously in the same request lifecycle.
 *
 * The processing is fire-and-forget — it does not block the HTTP response.
 */
export function createQueue(name) {
  return {
    add: async (jobName, data) => {
      const processor = processors[name];
      if (!processor) {
        console.log(`[Queue] No processor registered for "${name}" — skipping`);
        return null;
      }

      const startedAt = Date.now();
      console.log(`[Queue] Processing "${name}/${jobName}" inline...`);

      // Fire-and-forget: process asynchronously without blocking the caller
      processor(data)
        .then(() => {
          const ms = Date.now() - startedAt;
          console.log(`[Queue] ✅ Completed "${name}/${jobName}" in ${ms}ms`);
        })
        .catch((err) => {
          const ms = Date.now() - startedAt;
          console.error(
            `[Queue] ❌ Error in "${name}/${jobName}" after ${ms}ms:`,
            err.message,
          );
          if (err.stack) console.error(err.stack);
        });

      return { id: `inline-${Date.now()}` };
    },
  };
}
