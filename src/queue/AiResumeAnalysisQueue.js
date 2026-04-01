import { Worker } from "bullmq";
import { PDFParse } from "pdf-parse";
import fs from "fs";
import Jobs from "../models/Jobs.js";
import Application from "../models/Application.js";
import Skill from "../models/Skills.js";
import { aiResumeAnalysis } from "../services/AiResumeAnalyser.js";

const connection = { host: "127.0.0.1", port: 6379 };

const normalizeSkills = (raw) => {
  const arr = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return [...new Set(arr.map((s) => s.toLowerCase().trim()).filter(Boolean))];
};

const registerSkills = async (skills) => {
  if (!skills.length) return;
  await Skill.bulkWrite(
    skills.map((name) => ({
      updateOne: {
        filter: { name },
        update: { $setOnInsert: { name } },
        upsert: true,
      },
    })),
    { ordered: false },
  );
};

const worker = new Worker(
  "ai-resume-analysis",

  async (job) => {
    try {
      const { applicationId, jobId, resume } = job.data;

      //Find the Job first
      const existingJob = await Jobs.findById(jobId);
      if (!existingJob) {
        throw new Error("Job not found for Job ID: " + jobId);
      }

      let extractedText = "";

      if (resume) {
        try {
          const fileBuffer = fs.readFileSync(resume);
          const uint8Array = new Uint8Array(fileBuffer);
          const parser = new PDFParse(uint8Array);
          const pdfData = await parser.getText();
          extractedText = pdfData.text;
          console.log(
            `[Worker] ✅ PDF parsed | chars extracted: ${extractedText.length}`,
          );
        } catch (pdfError) {
          console.error(
            "[Worker] PDF parse failed (non-critical):",
            pdfError.message,
          );
          await Application.findByIdAndUpdate(applicationId, {
            $set: { analysisResume: "failed" },
          });
          return;
        }
      }

      const aiData = await aiResumeAnalysis(
        existingJob.title,
        existingJob.description,
        existingJob.experienceLevel,
        existingJob.skills,
        extractedText,
      );

      //Update the Application with the AI Analysis results
      const normalizedSkills = normalizeSkills(aiData.extractedSkills);
      await registerSkills(normalizedSkills);

      await Application.findByIdAndUpdate(applicationId, {
        $set: {
          analysisResume: "completed",
          extractedSkills: normalizedSkills,
          extractedExperience: aiData.extractedExperience,
          experienceLevel: aiData.experienceLevel,
          "aiResumeToJobAnalysis.aiScore": aiData.aiResumeToJobAnalysis.aiScore,
          "aiResumeToJobAnalysis.jobRelevanceScore":
            aiData.aiResumeToJobAnalysis.jobRelevanceScore,
          "aiResumeToJobAnalysis.jobMatchScore":
            aiData.aiResumeToJobAnalysis.jobMatchScore,
        },
      });

      console.log(
        `[Worker] Application ${applicationId} enriched with AI scores`,
      );
    } catch (error) {
      console.error("Error in AI Resume Analysis Worker: ", error);

      // Mark analysis as failed so it's visible
      try {
        await Application.findByIdAndUpdate(job.data.applicationId, {
          $set: { analysisResume: "failed" },
        });
      } catch (_) {}

      throw error;
    }
  },

  { connection },
);

worker.on("active", (job) => {
  // Fires the moment the worker picks up a job and starts running it.
  console.log(
    `[Worker] 🔄 Started job "${job.name}" | id: ${job.id} | applicationId: ${job.data.applicationId}`,
  );
});

worker.on("completed", (job) => {
  // Fires when the processor function returns without throwing.
  console.log(
    `[Worker] ✅ Completed job "${job.name}" | id: ${job.id} | applicationId: ${job.data.applicationId}`,
  );
});

worker.on("failed", (job, err) => {
  // Fires when the processor throws an error (after all retries exhausted).
  console.error(
    `[Worker] ❌ Failed job "${job?.name}" | id: ${job?.id} | reason: ${err.message}`,
  );
});

worker.on("error", (err) => {
  // Fires for worker-level errors (e.g. Redis connection lost).
  // This is separate from job-level failures above.
  console.error("[Worker] 🔥 Worker error:", err.message);
});

console.log(
  "[Worker] 👂 resumeAnalysis worker started — listening on ai-job-queue",
);
