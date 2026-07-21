// AI-generate a draft InterviewPipeline from a job posting.
import Jobs from "../../models/Jobs.js";
import InterviewPipeline from "../../models/InterviewPipeline.js";
import { geminiGenerateJson } from "../../services/vertexGemini.service.js";
import {
  sendSuccessRes,
  sendErrorRes,
} from "../../utils/sendResponse.utils.js";

const STAGE_TYPES = [
  "verbal_round",
  "code_review_round",
  "dsa_round",
  "system_design_round",
  "design_round",
  "behavioral_round",
  "cultural_fit_round",
];

const DEFAULT_STAGES = [
  {
    order: 0,
    type: "verbal_round",
    label: "Verbal Round",
    durationMinutes: 14,
    config: { questionCountMin: 5, questionCountMax: 10 },
  },
];

const normalizeStages = (raw) => {
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.stages)
      ? raw.stages
      : null;
  if (!list?.length) return null;

  const stages = list.map((s, i) => ({
    order: i,
    type: s.type,
    label: String(s.label || s.type || "").trim(),
    durationMinutes: Math.min(
      15,
      Math.max(1, Math.round(Number(s.durationMinutes)) || 14),
    ),
    config: s.config && typeof s.config === "object" ? s.config : {},
  }));

  if (stages.some((s) => !STAGE_TYPES.includes(s.type) || !s.label))
    return null;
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
        userPrompt: `Suggest an interview pipeline for this job. Return ONLY a JSON array of stages.
Each stage: { "type", "label", "durationMinutes" (integer 1-15), "config" }.
Allowed type: ${STAGE_TYPES.join(", ")}.
config by type: verbal_round {questionCountMin,questionCountMax}; code_review_round {reviewCount}; dsa_round {problemCount,language}; system_design_round {canvasEnabled}; design_round {}; behavioral_round {}; cultural_fit_round {}.
Job: title=${job.title}; type=${job.type}; experienceLevel=${job.experienceLevel}; skills=${(job.skills || []).join(", ")}; description=${job.description}`,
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
