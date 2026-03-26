import {
  processResumeAnalysis,
  processFinalAnalysis,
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

      console.log(`[Queue] Processing "${name}/${jobName}" inline...`);

      // Fire-and-forget: process asynchronously without blocking the caller
      processor(data).catch((err) => {
        console.error(`[Queue] ❌ Error in "${name}/${jobName}":`, err.message);
      });

      return { id: `inline-${Date.now()}` };
    },
  };
}
