// Complete the current stage and advance (or finish) the interview.
import Interview from "../../models/Interview.js";
import InterviewSession from "../../models/InterviewSession.js";
import {
  sendSuccessRes,
  sendErrorRes,
} from "../../utils/sendResponse.utils.js";

export const completeStage = async (req, res) => {
  try {
    const interview = await Interview.findOne({ token: req.params.token });
    if (!interview) return sendErrorRes(res, 404, null, "Interview not found");

    const session = await InterviewSession.findOne({
      interviewId: interview._id,
      stageOrder: interview.currentStageIndex,
    });
    if (!session)
      return sendErrorRes(res, 404, null, "Current stage session not found");

    session.status = "completed";
    session.completedAt = new Date();
    await session.save();

    const nextIndex = interview.currentStageIndex + 1;
    const stages = interview.stagesSnapshot || [];

    if (nextIndex < stages.length) {
      const next = stages[nextIndex];
      interview.currentStageIndex = nextIndex;
      await interview.save();

      await InterviewSession.create({
        interviewId: interview._id,
        stageOrder: nextIndex,
        stageType: next.type,
        stageConfig: next.config || {},
        durationMinutes: next.durationMinutes,
        status: "pending",
      });

      return sendSuccessRes(res, 200, "Stage completed", {
        done: false,
        nextStage: next.type,
      });
    }

    interview.status = "completed";
    interview.completedAt = new Date();
    await interview.save();

    return sendSuccessRes(res, 200, "Interview completed", { done: true });
  } catch (error) {
    console.error("Error in completeStage:", error);
    return sendErrorRes(res, 500, error, "Failed to complete stage");
  }
};
