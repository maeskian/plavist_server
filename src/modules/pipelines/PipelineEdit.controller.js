// Recruiter get / edit / publish InterviewPipeline.
import InterviewPipeline from "../../models/InterviewPipeline.js";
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

const validateStages = (stages) => {
  if (!Array.isArray(stages)) return "stages must be an array";
  for (let i = 0; i < stages.length; i++) {
    const s = stages[i];
    if (!STAGE_TYPES.includes(s?.type))
      return `Invalid stage type at index ${i}`;
    if (typeof s.durationMinutes !== "number" || s.durationMinutes > 15)
      return `durationMinutes must be <= 15 at index ${i}`;
    if (s.order !== i)
      return `order values must be sequential starting at 0 (expected ${i} at index ${i})`;
  }
  return null;
};

export const getPipeline = async (req, res) => {
  try {
    const pipeline = await InterviewPipeline.findOne({ jobId: req.params.jobId });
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
    const err = validateStages(stages);
    if (err) return sendErrorRes(res, 400, null, err);

    const pipeline = await InterviewPipeline.findById(req.params.pipelineId);
    if (!pipeline) return sendErrorRes(res, 404, null, "Pipeline not found");

    pipeline.stages = stages;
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

    pipeline.status = "published";
    await pipeline.save();

    return sendSuccessRes(res, 200, "Pipeline published", { pipeline });
  } catch (error) {
    console.error("Error in publishPipeline:", error);
    return sendErrorRes(res, 500, error, "Failed to publish pipeline");
  }
};
