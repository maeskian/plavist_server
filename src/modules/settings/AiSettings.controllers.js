import AiSettings, { DEFAULT_AI_SETTINGS } from "../../models/AiSettings.js";
import Company from "../../models/Company.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
} from "../../utils/sendResponse.utils.js";

// Get settings for the logged-in user's company
const getAiSettings = async (req, res) => {
  try {
    const userId = req.user.id;

    const company = await Company.findOne({ createdBy: userId });
    if (!company) {
      return sendErrorRes(res, 404, null, "No company found for this user");
    }

    const settings = await AiSettings.findOne({ companyId: company._id });

    // Return defaults if no settings saved yet
    if (!settings) {
      return sendSuccessRes(res, 200, "Using default AI settings", {
        settings: DEFAULT_AI_SETTINGS,
        usingDefaults: true,
      });
    }

    sendSuccessRes(res, 200, "AI settings fetched successfully", { settings });
  } catch (error) {
    console.error("Error in getAiSettings controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch AI settings");
  }
};

// Create or update settings (upsert)
const upsertAiSettings = async (req, res) => {
  try {
    const userId = req.user.id;
    const { interview, resumeAnalyser, finalAnalyser } = req.body;

    if (!interview && !resumeAnalyser && !finalAnalyser) {
      return sendValidationRes(
        res,
        null,
        "Provide at least one settings section (interview, resumeAnalyser, finalAnalyser)",
      );
    }

    const company = await Company.findOne({ createdBy: userId });
    if (!company) {
      return sendErrorRes(res, 404, null, "No company found for this user");
    }

    const updateFields = {};
    if (interview) updateFields.interview = interview;
    if (resumeAnalyser) updateFields.resumeAnalyser = resumeAnalyser;
    if (finalAnalyser) updateFields.finalAnalyser = finalAnalyser;

    const settings = await AiSettings.findOneAndUpdate(
      { companyId: company._id },
      {
        $set: updateFields,
        $setOnInsert: { companyId: company._id, createdBy: userId },
      },
      { new: true, upsert: true, runValidators: true },
    );

    sendSuccessRes(res, 200, "AI settings saved successfully", { settings });
  } catch (error) {
    console.error("Error in upsertAiSettings controller:", error);
    sendErrorRes(res, 500, error, "Failed to save AI settings");
  }
};

// Delete settings (revert to defaults)
const deleteAiSettings = async (req, res) => {
  try {
    const userId = req.user.id;

    const company = await Company.findOne({ createdBy: userId });
    if (!company) {
      return sendErrorRes(res, 404, null, "No company found for this user");
    }

    const deleted = await AiSettings.findOneAndDelete({
      companyId: company._id,
    });

    if (!deleted) {
      return sendErrorRes(res, 404, null, "No AI settings found to delete");
    }

    sendSuccessRes(res, 200, "AI settings deleted — using defaults now", null);
  } catch (error) {
    console.error("Error in deleteAiSettings controller:", error);
    sendErrorRes(res, 500, error, "Failed to delete AI settings");
  }
};

export { getAiSettings, upsertAiSettings, deleteAiSettings };
