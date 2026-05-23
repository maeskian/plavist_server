import User from "../../models/User.js";
import UserActivity from "../../models/UserActivity.js";
import {
  computeUserJourney,
  getLastActivity,
  getLastFailedApi,
} from "../../services/userJourney.service.js";
import { recordPageView } from "../../middlewares/activityTracking.middleware.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendValidationRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";

const trackEvent = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return sendValidationRes(res, null, "Authentication required");
    }

    const { path, sessionId, metadata } = req.body;
    if (!path) {
      return sendValidationRes(res, null, "path is required");
    }

    await recordPageView({
      userId,
      path,
      sessionId: sessionId || req.headers["x-session-id"] || "",
      metadata: metadata || {},
    });

    sendSuccessRes(res, 201, "Event recorded", { path });
  } catch (error) {
    sendErrorRes(res, 500, error, "Failed to record event");
  }
};

const getTrackingUsers = async (req, res) => {
  try {
    const { page = 1, limit = 20, search, role } = req.query;
    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 20;
    const skip = (pageNum - 1) * limitNum;

    const filter = {};
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: "i" } },
        { email: { $regex: search, $options: "i" } },
      ];
    }
    if (role) filter.role = role;

    const [users, total] = await Promise.all([
      User.find(filter)
        .select("-password")
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limitNum),
      User.countDocuments(filter),
    ]);

    const enriched = await Promise.all(
      users.map(async (user) => {
        const journey = await computeUserJourney(user);
        const lastActivity = await getLastActivity(user._id);
        return {
          ...user.toObject(),
          currentStage: journey.currentStage,
          completedStages: journey.completedStages,
          profileStatus: journey.profileStatus,
          lastSeenAt: lastActivity?.createdAt || user.updatedAt,
          lastPath: lastActivity?.path || null,
        };
      }),
    );

    const totalPages = Math.ceil(total / limitNum);
    sendPaginatedResponse(
      res,
      enriched,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
        hasNextPage: pageNum < totalPages,
        hasPrevPage: pageNum > 1,
      },
      "Tracking users fetched",
    );
  } catch (error) {
    sendErrorRes(res, 500, error, "Failed to fetch tracking users");
  }
};

const getTrackingUserById = async (req, res) => {
  try {
    const { id } = req.params;
    const user = await User.findById(id).select("-password");
    if (!user) {
      return sendErrorRes(res, 404, null, "User not found");
    }

    const [journey, lastActivity, lastFailedApi, timeline] = await Promise.all([
      computeUserJourney(user),
      getLastActivity(user._id),
      getLastFailedApi(user._id),
      UserActivity.find({ userId: user._id })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
    ]);

    sendSuccessRes(res, 200, "User journey fetched", {
      user,
      journey,
      lastActivity,
      lastFailedApi,
      timeline,
    });
  } catch (error) {
    sendErrorRes(res, 500, error, "Failed to fetch user journey");
  }
};

export { trackEvent, getTrackingUsers, getTrackingUserById };
