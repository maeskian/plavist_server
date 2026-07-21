// BullMQ workers for AI analysis jobs and transactional email delivery.
import { Worker } from "bullmq";
import { redisConnection } from "../config/Connection.js";
import {
  processResumeAnalysis,
  processFinalAnalysis,
  processStageAnalysis,
  processCandidateMentorAnalysis,
} from "./jobProcessors.js";
import * as mail from "../services/mail.service.js";

const defaultJobOptions = {
  connection: redisConnection,
  concurrency: 5,
  attempts: 5,
  backoff: { type: "exponential", delay: 5000 },
};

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

const finalAnalysisWorker = new Worker(
  "ai-final-analysis",
  async (job) => {
    if (job.name === "generate-stage-analysis") {
      await processStageAnalysis({ sessionId: job.data.sessionId });
      return;
    }
    await processFinalAnalysis({ interviewId: job.data.interviewId });
  },
  defaultJobOptions,
);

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
  { ...defaultJobOptions, concurrency: 10 },
);

const workers = [
  resumeWorker,
  finalAnalysisWorker,
  mentorAnalysisWorker,
  emailWorker,
];

workers.forEach((worker) => {
  worker.on("completed", (job) => {
    console.log(`[Worker] ${worker.name} — job ${job.id} completed`);
  });
  worker.on("failed", (job, err) => {
    console.error(
      `[Worker] ${worker.name} — job ${job?.id} failed: ${err.message}`,
    );
  });
});

console.log("[Workers] All background workers started");
