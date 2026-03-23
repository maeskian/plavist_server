import { Worker } from "bullmq";
import Interview from "../models/Interview.js";
import Application from "../models/Application.js";
import {
  generateAnswerFeedback,
  generateFullInterviewAnalysis,
} from "../services/AiInterviewAnalysis.js";

// ─────────────────────────────────────────────────────────────────────────────
// Redis connection — must match the Queue in Interview.controllers.js
// ─────────────────────────────────────────────────────────────────────────────
const connection = { host: "127.0.0.1", port: 6379 };

// ─────────────────────────────────────────────────────────────────────────────
// WHY A SEPARATE WORKER?
// ─────────────────────────────────────────────────────────────────────────────
// Ollama AI calls take 5–30 seconds. If we did them inside the HTTP handler
// the candidate would stare at a spinner after every answer.
//
// Instead, submitAnswer in Interview.controllers.js does:
//   1. Saves the answer to MongoDB instantly
//   2. Sends HTTP 200 back to the candidate   ← candidate is free to continue
//   3. Drops a message into Redis via aiInterviewerFeedbackQueue.add()
//
// This worker sits idle watching Redis. When a message arrives it wakes up
// and runs the AI call in the background. The candidate never waits.
//
// Two job types land in this queue:
//   "generate-feedback"       — after EACH answer  → per-question feedback
//   "generate-full-analysis"  — after ALL answers   → overall hire assessment
// ─────────────────────────────────────────────────────────────────────────────

const worker = new Worker(
  // Queue name — must match aiInterviewerFeedbackQueue in Interview.controllers.js
  "ai-interviewer-queue",

  async (job) => {
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    // JOB TYPE 1: generate-feedback
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    if (job.name === "generate-feedback") {
      const {
        interviewId,
        questionIndex,
        question,
        answer,
        jobTitle,
        experienceLevel,
      } = job.data;

      // Step 1: Call the AI for feedback on this single answer
      const feedbackData = await generateAnswerFeedback(
        question,
        answer,
        jobTitle,
        experienceLevel,
      );

      // Step 2: Save feedback into the interview document
      const interview = await Interview.findById(interviewId);
      if (!interview) {
        console.error(`[InterviewWorker] Interview not found: ${interviewId}`);
        return;
      }

      const existingIdx = interview.feedbackPerQuestion.findIndex(
        (f) => f.questionIndex === questionIndex,
      );

      if (existingIdx !== -1) {
        interview.feedbackPerQuestion[existingIdx].feedback =
          feedbackData.feedback;
      } else {
        interview.feedbackPerQuestion.push({
          questionIndex,
          feedback: feedbackData.feedback,
        });
      }

      await interview.save();
      console.log(
        `[InterviewWorker] ✅ Feedback saved for Q${questionIndex + 1} | interview: ${interviewId}`,
      );
    }

    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    // JOB TYPE 2: generate-full-analysis
    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    if (job.name === "generate-full-analysis") {
      const { interviewId, jobTitle, experienceLevel } = job.data;

      // Step 1: Load the interview with all its answers
      const interview = await Interview.findById(interviewId);
      if (!interview) {
        console.error(`[InterviewWorker] Interview not found: ${interviewId}`);
        return;
      }

      // Step 2: Build the transcript array the AI expects
      const questionsWithAnswers = interview.answers
        .sort((a, b) => a.questionIndex - b.questionIndex)
        .map((a) => {
          const fb = interview.feedbackPerQuestion.find(
            (f) => f.questionIndex === a.questionIndex,
          );
          return {
            question: a.question,
            answer: a.answer,
            feedback: fb?.feedback || "",
          };
        });

      // Step 3: Call the AI for the full interview analysis
      const analysisData = await generateFullInterviewAnalysis(
        interview.candidateName,
        jobTitle,
        experienceLevel,
        questionsWithAnswers,
      );

      // Step 4: Write the analysis into Interview document
      interview.aiAnalysis = {
        overallScore: analysisData.overallScore,
        communicationScore: analysisData.communicationScore,
        technicalScore: analysisData.technicalScore,
        summary: analysisData.summary,
        strengths: analysisData.strengths || [],
        weaknesses: analysisData.weaknesses || [],
        greenFlags: analysisData.greenFlags || [],
        redFlags: analysisData.redFlags || [],
        recommendation: analysisData.recommendation,
        analyzedAt: new Date(),
      };
      interview.status = "analyzed";
      await interview.save();

      console.log(
        `[InterviewWorker] ✅ Full analysis saved | interview: ${interviewId} | recommendation: ${analysisData.recommendation}`,
      );

      // Step 5: Update the Application with final analysis and status
      const recommendationToStatus = {
        strong_yes: "ai_shortlisted",
        yes: "ai_shortlisted",
        neutral: "ai_interview_complete",
        no: "ai_rejected",
        strong_no: "ai_rejected",
      };

      const newStatus =
        recommendationToStatus[analysisData.recommendation] ||
        "ai_interview_complete";

      const rejectionReason =
        newStatus === "ai_rejected"
          ? analysisData.summary || "Did not meet requirements"
          : null;

      await Application.findByIdAndUpdate(interview.applicationId, {
        $set: {
          status: newStatus,
          "aiFinalInterviewAnalysis.matchScore":
            analysisData.matchScore || analysisData.overallScore,
          "aiFinalInterviewAnalysis.summary": analysisData.summary,
          "aiFinalInterviewAnalysis.strengths": analysisData.strengths || [],
          "aiFinalInterviewAnalysis.weaknesses": analysisData.weaknesses || [],
          "aiFinalInterviewAnalysis.greenFlags": analysisData.greenFlags || [],
          "aiFinalInterviewAnalysis.redFlags": analysisData.redFlags || [],
          "aiFinalInterviewAnalysis.analyzedAt": new Date(),
          "aiFinalInterviewAnalysis.recommendation":
            analysisData.recommendation,
          "aiFinalInterviewAnalysis.aiRejectionReason": rejectionReason,
        },
      });

      console.log(
        `[InterviewWorker] ✅ Application ${interview.applicationId} status → ${newStatus}`,
      );
    }
  },
  { connection },
);

// ── Event listeners — same pattern as resumeAnalysis.worker.js ──────────────

worker.on("active", (job) => {
  console.log(`[InterviewWorker] 🔄 Started job "${job.name}" | id: ${job.id}`);
});

worker.on("completed", (job) => {
  console.log(
    `[InterviewWorker] ✅ Completed job "${job.name}" | id: ${job.id}`,
  );
});

worker.on("failed", (job, err) => {
  console.error(
    `[InterviewWorker] ❌ Failed job "${job?.name}" | id: ${job?.id} | reason: ${err.message}`,
  );
});

worker.on("error", (err) => {
  console.error("[InterviewWorker] 🔥 Worker error:", err.message);
});

console.log(
  "[InterviewWorker] 👂 interviewAnalysis worker started — listening on ai-interviewer-queue",
);
