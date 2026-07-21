// Super-admin payment listing and revenue stats.
import Payment from "../../models/Payment.js";
import {
  sendSuccessRes,
  sendErrorRes,
  sendPaginatedResponse,
} from "../../utils/sendResponse.utils.js";

const getAllPaymentsAdmin = async (req, res) => {
  try {
    const { page = 1, limit = 20, type, status, from, to } = req.query;
    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 20;
    const skip = (pageNum - 1) * limitNum;

    const filter = {};
    if (type) filter.type = type;
    if (status) filter.status = status;
    if (from || to) {
      filter.createdAt = {};
      if (from) filter.createdAt.$gte = new Date(from);
      if (to) filter.createdAt.$lte = new Date(to);
    }

    const [payments, total] = await Promise.all([
      Payment.find(filter)
        .populate("userId", "name email role")
        .populate("candidateId", "contactEmail profileStatus")
        .populate("companyId", "name")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum),
      Payment.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / limitNum);
    sendPaginatedResponse(
      res,
      payments,
      {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages,
        hasNextPage: pageNum < totalPages,
        hasPrevPage: pageNum > 1,
      },
      "Payments fetched successfully",
    );
  } catch (error) {
    console.error("[Payments] admin list error:", error);
    sendErrorRes(res, 500, error, "Failed to fetch payments");
  }
};

const getPaymentsStatsAdmin = async (req, res) => {
  try {
    const [byType, byStatus, recentPaid] = await Promise.all([
      Payment.aggregate([
        { $match: { status: "paid" } },
        {
          $group: {
            _id: "$type",
            count: { $sum: 1 },
            totalPaise: { $sum: "$amountPaise" },
          },
        },
      ]),
      Payment.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      Payment.find({ status: "paid" })
        .populate("userId", "name email")
        .sort({ paidAt: -1 })
        .limit(10),
    ]);

    const totalRevenuePaise = byType.reduce((s, t) => s + (t.totalPaise || 0), 0);

    sendSuccessRes(res, 200, "Payment stats fetched", {
      byType,
      byStatus,
      totalRevenuePaise,
      recentPaid,
    });
  } catch (error) {
    console.error("[Payments] admin stats error:", error);
    sendErrorRes(res, 500, error, "Failed to fetch payment stats");
  }
};

export { getAllPaymentsAdmin, getPaymentsStatsAdmin };
