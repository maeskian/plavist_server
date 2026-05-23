import {
  sendErrorRes,
  sendSuccessRes,
  sendValidationRes,
} from "../../utils/sendResponse.utils.js";
import { toDownloadableUrl } from "../../utils/fileAccess.utils.js";

/** GET /api/storage/download-url?ref=applications/... or full S3 URL */
export const getDownloadUrl = async (req, res) => {
  try {
    const ref = req.query.ref;
    if (!ref || typeof ref !== "string") {
      return sendValidationRes(res, null, "Query param ref is required");
    }

    const url = await toDownloadableUrl(ref.trim());
    if (!url || url === ref) {
      return sendErrorRes(
        res,
        400,
        null,
        "Could not generate download URL for this file",
      );
    }

    return sendSuccessRes(res, 200, "Download URL generated", { url });
  } catch (error) {
    console.error("[Storage] getDownloadUrl:", error);
    return sendErrorRes(res, 500, error, "Failed to generate download URL");
  }
};
