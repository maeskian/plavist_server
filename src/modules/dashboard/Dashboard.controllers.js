// Super-admin dashboard aggregation handler.

import User from "../../models/User.js";
import Company from "../../models/Company.js";
import Jobs from "../../models/Jobs.js";
import Application from "../../models/Application.js";
import Interview from "../../models/Interview.js";
import Candidate from "../../models/Candidate.js";
import Payment from "../../models/Payment.js";
import CompanySubscription from "../../models/CompanySubscription.js";
import {
  sendSuccessRes,
  sendErrorRes,
} from "../../utils/sendResponse.utils.js";

const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(0, 0, 0, 0);
  return d;
};

const dailySeries = async (Model, dateField = "createdAt", match = {}) => {
  const since = daysAgo(30);
  return Model.aggregate([
    { $match: { ...match, [dateField]: { $gte: since } } },
    {
      $group: {
        _id: {
          $dateToString: { format: "%Y-%m-%d", date: `$${dateField}` },
        },
        count: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ]);
};

const getAdminDashboard = async (req, res) => {
  try {
    const [
      usersByRole,
      totalCompanies,
      jobsByStatus,
      applicationsByStatus,
      interviewsByStatus,
      totalCandidates,
      paymentStats,
      activeSubscriptions,
      signupsDaily,
      applicationsDaily,
      interviewsDaily,
      recentUsers,
      recentApplications,
      recentInterviews,
    ] = await Promise.all([
      User.aggregate([
        { $group: { _id: "$role", count: { $sum: 1 } } },
      ]),
      Company.countDocuments(),
      Jobs.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      Application.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      Interview.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      Candidate.countDocuments(),
      Payment.aggregate([
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
            totalPaise: { $sum: "$amountPaise" },
          },
        },
      ]),
      CompanySubscription.countDocuments({ status: "active" }),
      dailySeries(User),
      dailySeries(Application),
      dailySeries(Interview),
      User.find()
        .select("-password")
        .sort({ createdAt: -1 })
        .limit(10),
      Application.find()
        .populate("jobId", "title")
        .populate("companyId", "name")
        .sort({ createdAt: -1 })
        .limit(10),
      Interview.find()
        .populate("jobId", "title")
        .populate("companyId", "name")
        .select(
          "candidateName candidateEmail status interviewType createdAt completedAt",
        )
        .sort({ createdAt: -1 })
        .limit(10),
    ]);

    const paidAgg = paymentStats.find((p) => p._id === "paid") || {
      count: 0,
      totalPaise: 0,
    };

    sendSuccessRes(res, 200, "Admin dashboard fetched", {
      counts: {
        usersByRole,
        companies: totalCompanies,
        jobsByStatus,
        applicationsByStatus,
        interviewsByStatus,
        candidates: totalCandidates,
        activeSubscriptions,
        paidOrders: paidAgg.count,
        totalRevenuePaise: paidAgg.totalPaise,
      },
      charts: {
        signupsDaily,
        applicationsDaily,
        interviewsDaily,
      },
      recent: {
        users: recentUsers,
        applications: recentApplications,
        interviews: recentInterviews,
      },
    });
  } catch (error) {
    console.error("[Dashboard] admin error:", error);
    sendErrorRes(res, 500, error, "Failed to fetch admin dashboard");
  }
};

export { getAdminDashboard };
