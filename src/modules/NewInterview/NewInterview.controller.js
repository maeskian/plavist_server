import Interview from "../../models/Interview.js";
import InterviewSession from "../../models/InterviewSession.js";
import { ROUND_TYPES, ROUND_STATUS } from "../../models/InterviewSession.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";
