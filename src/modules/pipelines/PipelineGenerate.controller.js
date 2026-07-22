// AI-generate a draft InterviewPipeline from a job posting.
// Each stage gets an interviewerKey (tech_verbal / design_verbal / code_review / …).
import Jobs from "../../models/Jobs.js";
import InterviewPipeline from "../../models/InterviewPipeline.js";
import { geminiGenerateJson } from "../../services/vertexGemini.service.js";
import {
  sendSuccessRes,
  sendErrorRes,
} from "../../utils/sendResponse.utils.js";
import {
  defaultInterviewerKey,
  INTERVIEWER_KEYS,
} from "../../utils/seedInterviewers.utils.js";

const STAGE_TYPES = ["verbal_round", "code_review_round"];

const defaultStagesForJob = (jobType) => {
  if (jobType === "design") {
    return [
      {
        order: 0,
        type: "verbal_round",
        label: "Design Verbal",
        durationMinutes: 14,
        interviewerKey: "design_verbal",
        config: { questionCountMin: 5, questionCountMax: 10 },
      },
      {
        order: 1,
        type: "verbal_round",
        label: "HR Round",
        durationMinutes: 12,
        interviewerKey: "hr_design",
        config: { questionCountMin: 5, questionCountMax: 8 },
      },
    ];
  }
  // coding (+ other) default: tech verbal → code review
  return [
    {
      order: 0,
      type: "verbal_round",
      label: "Technical Verbal",
      durationMinutes: 14,
      interviewerKey: "tech_verbal",
      config: { questionCountMin: 5, questionCountMax: 10 },
    },
    {
      order: 1,
      type: "code_review_round",
      label: "Code Review",
      durationMinutes: 15,
      interviewerKey: "code_review",
      config: { reviewCount: 2 },
    },
  ];
};

const normalizeStages = (raw, jobType) => {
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
      let config =
        s.config && typeof s.config === "object" ? { ...s.config } : {};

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

      // Prefer explicit key from AI/recruiter; else pick by stage + job type
      let interviewerKey = String(s.interviewerKey || "").trim();
      if (!INTERVIEWER_KEYS.includes(interviewerKey)) {
        interviewerKey = defaultInterviewerKey(type, jobType);
      }

      return {
        order: i,
        type,
        label: String(s.label || s.type || "").trim() || type,
        durationMinutes,
        interviewerKey,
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

    const jobType = job.type || "coding";
    let stages = defaultStagesForJob(jobType);

    try {
      const raw = await geminiGenerateJson({
        userPrompt: `Suggest an interview pipeline for this job. Return ONLY a JSON array of 1-3 stages.
Each stage: { "type", "label", "durationMinutes" (integer 1-15), "interviewerKey", "config" }.
Allowed types ONLY: verbal_round, code_review_round.
Allowed interviewerKey values:
- tech_verbal (verbal_round, coding technical screen)
- design_verbal (verbal_round, graphic/design screen)
- code_review (code_review_round only)
- hr_coding (verbal_round, HR/behavioral for engineering)
- hr_design (verbal_round, HR/behavioral for design)
- verbal_round config: { questionCountMin (5-10), questionCountMax (5-10, >= min) }
- code_review_round config: { reviewCount (1 or 2) }
Prefer for coding jobs: tech_verbal then code_review.
Prefer for design jobs: design_verbal then optionally hr_design.
Job: title=${job.title}; type=${jobType}; experienceLevel=${job.experienceLevel}; skills=${(job.skills || []).join(", ")}; description=${String(job.description || "").slice(0, 1200)}`,
        temperature: 0.2,
        maxOutputTokens: 2048,
      });
      stages = normalizeStages(raw, jobType) || defaultStagesForJob(jobType);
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
