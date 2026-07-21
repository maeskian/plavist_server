// Complete the current stage and advance (or finish) the interview.
import Interview from "../../models/Interview.js";
import { completeCurrentStage } from "./completeCurrentStage.js";
import {
  sendSuccessRes,
  sendErrorRes,
} from "../../utils/sendResponse.utils.js";

export const completeStage = async (req, res) => {
  try {
    const interview = await Interview.findOne({ token: req.params.token });
    if (!interview) return sendErrorRes(res, 404, null, "Interview not found");
    if (["completed", "analyzed"].includes(interview.status)) {
      return sendSuccessRes(res, 200, "Interview completed", { done: true });
    }

    const result = await completeCurrentStage(interview);
    if (result.done) {
      return sendSuccessRes(res, 200, "Interview completed", { done: true });
    }
    return sendSuccessRes(res, 200, "Stage completed", {
      done: false,
      nextStage: result.nextStage?.type,
      stageOrder: result.stageOrder,
    });
  } catch (error) {
    console.error("Error in completeStage:", error);
    return sendErrorRes(res, 500, error, error.message || "Failed to complete stage");
  }
};
