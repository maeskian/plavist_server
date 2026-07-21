//This is InterviewPipeline Controller

import { sendErrorRes } from "../../utils/sendResponse.utils";

//Motive - After a job is created, we need AI to analyse the job and the experience and everything and create Interview Pipeline based on that it can be 1 interview or 2 or 3 or more based on the job and the experience.

//AI Interview Pipeline Created by AI based on the Job and the Experience and it will create that much Interview Pipeline as needed.
const createInterviewPipeline = async (req, res) => {
  try {
    const { jobId } = req.params;
    const userId = req.user._id;

    //Find a job and check if it is owned by the user
    const job = await Jobs.findById({ _id: jobId, createdBy: userId }).populate(
      "company",
    );
    if (!job) {
      return sendErrorRes(res, "Job not found", "Job not found");
    }
  } catch (error) {
    console.error("Error in createInterviewPipeline", error);
    return sendErrorRes(res, error, "Error in createInterviewPipeline");
  }
};
