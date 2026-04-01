import Skill from "../../models/Skills.js";
import {
  sendSuccessRes,
  sendErrorRes,
} from "../../utils/sendResponse.utils.js";

const getSkills = async (req, res) => {
  try {
    const skillDocs = await Skill.find({}).sort({ name: 1 }).lean();
    const skills = skillDocs.map((s) => s.name);

    return sendSuccessRes(res, 200, "Skills fetched successfully", { skills });
  } catch (error) {
    console.error("Error in getSkills controller:", error);
    return sendErrorRes(res, 500, error, "Failed to fetch skills");
  }
};

export { getSkills };
