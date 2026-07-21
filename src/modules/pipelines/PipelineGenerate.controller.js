// AI-generate a draft InterviewPipeline from a job posting.
import Jobs from "../../models/Jobs.js";
import InterviewPipeline from "../../models/InterviewPipeline.js";
import { geminiGenerateJson } from "../../services/vertexGemini.service.js";
import {
  sendSuccessRes,
  sendErrorRes,
} from "../../utils/sendResponse.utils.js";

const STAGE_TYPES = ["verbal_round", "code_review_round"];

const DEFAULT_STAGES = [
  {
    order: 0,
    type: "verbal_round",
    label: "Verbal Round",
    durationMinutes: 14,
    config: { questionCountMin: 5, questionCountMax: 10 },
  },
  {
    order: 1,
    type: "code_review_round",
    label: "Code Review",
    durationMinutes: 15,
    config: { reviewCount: 2 },
  },
];

const normalizeStages = (raw) => {
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.stages)
      ? raw.stages
      : null;
  if (!list?.length) return null;

  const stages = list
    .filter((s) => STAGE_TYPES.includes(s?.type))
    .map((s, i) => {
      const type = s.type;
      const durationMinutes = Math.min(
        15,
        Math.max(1, Math.round(Number(s.durationMinutes)) || 14),
      );
      let config = s.config && typeof s.config === "object" ? { ...s.config } : {};

      if (type === "verbal_round") {
        const min = Math.min(
          10,
          Math.max(5, Number(config.questionCountMin) || 5),
        );
        const max = Math.min(
          10,
          Math.max(min, Number(config.questionCountMax) || 10),
        );
        config = { questionCountMin: min, questionCountMax: max };
      } else if (type === "code_review_round") {
        const reviewCount = Math.min(
          2,
          Math.max(1, Math.round(Number(config.reviewCount) || 2)),
        );
        config = { reviewCount };
      }

      return {
        order: i,
        type,
        label: String(s.label || s.type || "").trim() || type,
        durationMinutes,
        config,
      };
    });

  if (!stages.length || stages.some((s) => !s.label)) return null;
  return stages;
};

export const generatePipeline = async (req, res) => {
  try {
    const { jobId } = req.params;
    const job = await Jobs.findById(jobId);
    if (!job) return sendErrorRes(res, 404, null, "Job not found");

    let stages = DEFAULT_STAGES;
    try {
      const raw = await geminiGenerateJson({
        userPrompt: `Suggest an interview pipeline for this job. Return ONLY a JSON array of 1-3 stages.
Each stage: { "type", "label", "durationMinutes" (integer 1-15), "config" }.
Allowed types ONLY: verbal_round, code_review_round.
- verbal_round config: { questionCountMin (5-10), questionCountMax (5-10, >= min) }
- code_review_round config: { reviewCount (1 or 2) }
Prefer: one verbal round (5-10 questions) then one code review (1-2 exercises) for coding roles.
For non-coding roles, verbal only is fine.
Job: title=${job.title}; type=${job.type}; experienceLevel=${job.experienceLevel}; skills=${(job.skills || []).join(", ")}; description=${String(job.description || "").slice(0, 1200)}`,
        temperature: 0.2,
        maxOutputTokens: 2048,
      });
      stages = normalizeStages(raw) || DEFAULT_STAGES;
    } catch (err) {
      console.warn(
        "[PipelineGenerate] Gemini failed, using default:",
        err.message,
      );
    }

    let pipeline = await InterviewPipeline.findOne({ jobId: job._id });
    if (pipeline) {
      pipeline.stages = stages;
      pipeline.status = "draft";
      pipeline.generatedBy = "ai";
      await pipeline.save();
    } else {
      pipeline = await InterviewPipeline.create({
        jobId: job._id,
        companyId: job.companyId,
        stages,
        status: "draft",
        generatedBy: "ai",
      });
    }

    return sendSuccessRes(res, 200, "Pipeline generated", { pipeline });
  } catch (error) {
    console.error("Error in generatePipeline:", error);
    return sendErrorRes(res, 500, error, "Failed to generate pipeline");
  }
};
