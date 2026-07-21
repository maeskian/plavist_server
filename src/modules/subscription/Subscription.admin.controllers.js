// Super-admin company subscription listing.
import CompanySubscription from "../../models/CompanySubscription.js";
import {
  sendErrorRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";

const getAllSubscriptionsAdmin = async (req, res) => {
  try {
    const { page = 1, limit = 20, status, planId } = req.query;
    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 20;
    const skip = (pageNum - 1) * limitNum;

    const filter = {};
    if (status) filter.status = status;
    if (planId) filter.planId = planId;

    const [subscriptions, total] = await Promise.all([
      CompanySubscription.find(filter)
        .populate("companyId", "name")
        .populate("userId", "name email")
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(limitNum),
      CompanySubscription.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / limitNum);
    sendPaginatedResponse(
      res,
      subscriptions,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
        hasNextPage: pageNum < totalPages,
        hasPrevPage: pageNum > 1,
      },
      "Subscriptions fetched successfully",
    );
  } catch (error) {
    console.error("[Subscriptions] admin list error:", error);
    sendErrorRes(res, 500, error, "Failed to fetch subscriptions");
  }
};

export { getAllSubscriptionsAdmin };
