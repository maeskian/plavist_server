// Skills search handler.

import Skill from "../../models/Skills.js";
import {
  sendSuccessRes,
  sendErrorRes,
} from "../../utils/sendResponse.utils.js";

const getSkills = async (req, res) => {
  try {
    const { search, limit } = req.query;
    const filter = {};
    if (search && String(search).trim()) {
      filter.name = { $regex: String(search).trim(), $options: "i" };
    }

    const max = Math.min(parseInt(limit, 10) || 500, 500);
    const skillDocs = await Skill.find(filter)
      .sort({ name: 1 })
      .limit(max)
      .lean();
    const skills = skillDocs.map((s) => s.name.toLowerCase());

    return sendSuccessRes(res, 200, "Skills fetched successfully", { skills });
  } catch (error) {
    console.error("Error in getSkills controller:", error);
    return sendErrorRes(res, 500, error, "Failed to fetch skills");
  }
};

export { getSkills };
