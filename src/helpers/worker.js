import { Worker } from "bullmq";
import { redisConnection } from "../config/Connection.js";
import {
  processResumeAnalysis,
  processFinalAnalysis,
  processScoringAnalysis,
  processCandidateMentorAnalysis,
} from "./jobProcessors.js";
import { notifyMatchingCandidates } from "../services/notifyTalentPool.service.js";
import * as mail from "../services/mail.service.js";

// ─── Retry config: 3 attempts, wait 30s then 60s then 120s between retries ───
const defaultJobOptions = {
  connection: redisConnection,
  concurrency: 5,
  attempts: 5,
  backoff: { type: "exponential", delay: 5000 },
};

// ─────────────────────────────────────────────────────────────────────────────
// WORKER 1: Resume Analysis
// Triggered when: candidate applies to a job
// Does: parses PDF, Gemini job-match scores → Application,
//       Gemini trust scores (impact/progression/skillDepth/environment/credibility) → ApplicationAnalysis
// ─────────────────────────────────────────────────────────────────────────────
const resumeWorker = new Worker(
  "ai-resume-analysis",
  async (job) => {
    await processResumeAnalysis({
      applicationId: job.data.applicationId,
      jobId: job.data.jobId,
      resume: job.data.resume,
    });
  },
  defaultJobOptions,
);

// ─────────────────────────────────────────────────────────────────────────────
// WORKER 2: Final Interview Analysis
// Triggered when: candidate ends an interview
// Does: runs full Gemini analysis on conversation, saves scores to Interview
// ─────────────────────────────────────────────────────────────────────────────
const finalAnalysisWorker = new Worker(
  "ai-final-analysis",
  async (job) => {
    await processFinalAnalysis({ interviewId: job.data.interviewId });
  },
  defaultJobOptions,
);

// ─────────────────────────────────────────────────────────────────────────────
// WORKER 3: Answer Scoring
// Triggered when: candidate ends an interview
// Does: scores each individual answer in the conversation
// ─────────────────────────────────────────────────────────────────────────────
const answerScoringWorker = new Worker(
  "ai-answer-scoring",
  async (job) => {
    await processScoringAnalysis({ interviewId: job.data.interviewId });
  },
  defaultJobOptions,
);

// ─────────────────────────────────────────────────────────────────────────────
// WORKER 4: Mentor Analysis
// Triggered when: final analysis completes
// Does: generates full mentor report (letter, action plan, resources etc.)
// ─────────────────────────────────────────────────────────────────────────────
const mentorAnalysisWorker = new Worker(
  "ai-mentor-analysis",
  async (job) => {
    await processCandidateMentorAnalysis({
      interviewId: job.data.interviewId,
      passed: job.data.passed,
      overallScore: job.data.overallScore,
    });
  },
  defaultJobOptions,
);

// ─────────────────────────────────────────────────────────────────────────────
// WORKER 5: Email
// Triggered when: any email needs to be sent (OTP, invite, pass/fail, etc.)
// Does: calls the correct mail.service function based on job.name
// job.name tells us WHICH email to send, job.data has the payload
// ─────────────────────────────────────────────────────────────────────────────
const emailWorker = new Worker(
  "email",
  async (job) => {
    switch (job.name) {
      case "send-otp":
        await mail.sendOtpEmail(job.data.email, job.data.otp, job.data.name);
        break;
      case "send-application-received":
        await mail.sendApplicationReceivedEmail(job.data);
        break;
      case "send-interview-invite":
        await mail.sendInterviewInviteEmail(job.data);
        break;
      case "send-interview-complete":
        await mail.sendInterviewCompleteEmail(job.data);
        break;
      case "send-general-pass":
        await mail.sendGeneralPassEmail(job.data);
        break;
      case "send-general-fail":
        await mail.sendGeneralFailEmail(job.data);
        break;
      case "send-skill-pass":
        await mail.sendSkillPassEmail(job.data);
        break;
      case "send-skill-fail":
        await mail.sendSkillFailEmail(job.data);
        break;
      case "send-analysis-ready":
        await mail.sendAnalysisReadyEmail(job.data);
        break;
      case "send-candidate-welcome":
        await mail.sendCandidateWelcomeEmail(job.data);
        break;
      case "send-recruiter-welcome":
        await mail.sendRecruiterWelcomeEmail(job.data);
        break;
      default:
        console.warn(`[EmailWorker] Unknown job name: ${job.name}`);
    }
  },
  { ...defaultJobOptions, concurrency: 10 }, // emails can run more in parallel
);

// ─────────────────────────────────────────────────────────────────────────────
// WORKER 6: Talent Pool Notify
// Triggered when: a job is published
// Does: loops through all matching talent pool candidates and sends job alert emails
// ─────────────────────────────────────────────────────────────────────────────
const talentPoolWorker = new Worker(
  "talent-pool-notify",
  async (job) => {
    await notifyMatchingCandidates(job.data.jobId);
  },
  { ...defaultJobOptions, concurrency: 1 }, // run one at a time, it loops internally
);

// ─── Log completed and failed jobs for every worker ───
const workers = [
  resumeWorker,
  finalAnalysisWorker,
  answerScoringWorker,
  mentorAnalysisWorker,
  emailWorker,
  talentPoolWorker,
];

workers.forEach((worker) => {
  worker.on("completed", (job) => {
    console.log(`[Worker] ✅ ${worker.name} — job ${job.id} completed`);
  });
  worker.on("failed", (job, err) => {
    console.error(
      `[Worker] ❌ ${worker.name} — job ${job?.id} failed: ${err.message}`,
    );
  });
});

console.log("[Workers] All background workers started");
