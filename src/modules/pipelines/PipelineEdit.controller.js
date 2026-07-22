// Recruiter get / edit / publish InterviewPipeline.
import InterviewPipeline from "../../models/InterviewPipeline.js";
import Jobs from "../../models/Jobs.js";
import {
  sendSuccessRes,
  sendErrorRes,
} from "../../utils/sendResponse.utils.js";
import {
  defaultInterviewerKey,
  INTERVIEWER_KEYS,
} from "../../utils/seedInterviewers.utils.js";

const STAGE_TYPES = ["verbal_round", "code_review_round"];

const normalizeStageConfig = (type, config = {}) => {
  if (type === "verbal_round") {
    const min = Math.min(10, Math.max(5, Number(config.questionCountMin) || 5));
    const max = Math.min(
      10,
      Math.max(min, Number(config.questionCountMax) || 10),
    );
    return { questionCountMin: min, questionCountMax: max };
  }
  if (type === "code_review_round") {
    return {
      reviewCount: Math.min(
        2,
        Math.max(1, Math.round(Number(config.reviewCount) || 2)),
      ),
    };
  }
  return {};
};

const resolveInterviewerKey = (stage, jobType) => {
  const key = String(stage?.interviewerKey || "").trim();
  if (INTERVIEWER_KEYS.includes(key)) {
    // code_review_round must use the code_review interviewer
    if (stage.type === "code_review_round" && key !== "code_review") {
      return "code_review";
    }
    return key;
  }
  return defaultInterviewerKey(stage.type, jobType);
};

const validateStages = (stages) => {
  if (!Array.isArray(stages)) return "stages must be an array";
  if (!stages.length) return "Add at least one stage";
  for (let i = 0; i < stages.length; i++) {
    const s = stages[i];
    if (!STAGE_TYPES.includes(s?.type))
      return `Invalid stage type at index ${i}`;
    if (typeof s.durationMinutes !== "number" || s.durationMinutes > 15)
      return `durationMinutes must be <= 15 at index ${i}`;
    if (typeof s.durationMinutes !== "number" || s.durationMinutes < 1)
      return `durationMinutes must be >= 1 at index ${i}`;
    if (!String(s.label || "").trim()) return `label required at index ${i}`;
    if (s.order !== i)
      return `order values must be sequential starting at 0 (expected ${i} at index ${i})`;
    if (!INTERVIEWER_KEYS.includes(String(s.interviewerKey || "").trim()))
      return `interviewerKey required/valid at index ${i}`;
  }
  return null;
};

export const getPipeline = async (req, res) => {
  try {
    const pipeline = await InterviewPipeline.findOne({
      jobId: req.params.jobId,
    });
    if (!pipeline) return sendErrorRes(res, 404, null, "Pipeline not found");
    return sendSuccessRes(res, 200, "Pipeline fetched", { pipeline });
  } catch (error) {
    console.error("Error in getPipeline:", error);
    return sendErrorRes(res, 500, error, "Failed to fetch pipeline");
  }
};

export const updatePipeline = async (req, res) => {
  try {
    const { stages } = req.body;
    const pipeline = await InterviewPipeline.findById(req.params.pipelineId);
    if (!pipeline) return sendErrorRes(res, 404, null, "Pipeline not found");

    const job = await Jobs.findById(pipeline.jobId).select("type");
    const jobType = job?.type || "coding";

    const normalized = (stages || []).map((s, i) => ({
      ...s,
      order: i,
      label: String(s.label || "").trim(),
      config: normalizeStageConfig(s.type, s.config),
      interviewerKey: resolveInterviewerKey(s, jobType),
    }));

    const err = validateStages(normalized);
    if (err) return sendErrorRes(res, 400, null, err);

    pipeline.stages = normalized;
    await pipeline.save();

    return sendSuccessRes(res, 200, "Pipeline updated", { pipeline });
  } catch (error) {
    console.error("Error in updatePipeline:", error);
    return sendErrorRes(res, 500, error, "Failed to update pipeline");
  }
};

export const publishPipeline = async (req, res) => {
  try {
    const pipeline = await InterviewPipeline.findById(req.params.pipelineId);
    if (!pipeline) return sendErrorRes(res, 404, null, "Pipeline not found");
    if (!pipeline.stages?.length)
      return sendErrorRes(res, 400, null, "Cannot publish an empty pipeline");

    const job = await Jobs.findById(pipeline.jobId).select("type");
    const jobType = job?.type || "coding";

    // Ensure every stage has a valid interviewerKey before publish
    pipeline.stages = pipeline.stages.map((s, i) => ({
      order: i,
      type: s.type,
      label: s.label,
      durationMinutes: s.durationMinutes,
      config: s.config,
      interviewerKey: resolveInterviewerKey(s, jobType),
    }));

    const err = validateStages(pipeline.stages);
    if (err) return sendErrorRes(res, 400, null, err);

    pipeline.status = "published";
    await pipeline.save();

    return sendSuccessRes(res, 200, "Pipeline published", { pipeline });
  } catch (error) {
    console.error("Error in publishPipeline:", error);
    return sendErrorRes(res, 500, error, "Failed to publish pipeline");
  }
};
