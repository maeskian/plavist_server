import Jobs from "../../models/Jobs.js";
import {
  sendSuccessRes,
  sendErrorRes,
} from "../../utils/sendResponse.utils.js";

const getSkills = async (req, res) => {
  try {
    const skillsPath = Jobs.schema.path("skills");
    const skills =
      skillsPath?.caster?.enumValues || skillsPath?.options?.enum || [];

    return sendSuccessRes(res, 200, "Skills fetched successfully", { skills });
  } catch (error) {
    console.error("Error in getSkills controller:", error);
    return sendErrorRes(res, 500, error, "Failed to fetch skills");
  }
};

export { getSkills };
