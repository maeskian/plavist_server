import mongoose from "mongoose";
import Jobs from "../../models/Jobs.js";
import Application from "../../models/Application.js";
import Interview from "../../models/Interview.js";
import Company from "../../models/Company.js";
import User from "../../models/User.js";
import {
  sendSuccessRes,
  sendErrorRes,
} from "../../utils/sendResponse.utils.js";

// ─── Admin Dashboard — company-level overview ───
const getCompanyDashboard = async (req, res) => {
  try {
    const userId = req.user.id;
    const company = await Company.findOne({ createdBy: userId });
    if (!company) {
      return sendErrorRes(res, 404, null, "Company not found");
    }

    const companyId = company._id;

    // Run all aggregations in parallel
    const [
      jobStats,
      applicationStats,
      interviewStats,
      recentApplications,
      recentJobs,
      jobsWithApplicationCounts,
      applicationsByStatus,
      interviewsByStatus,
      applicationsOverTime,
    ] = await Promise.all([
      // 1. Job counts by status
      Jobs.aggregate([
        { $match: { companyId } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            published: {
              $sum: { $cond: [{ $eq: ["$status", "published"] }, 1, 0] },
            },
            draft: {
              $sum: { $cond: [{ $eq: ["$status", "draft"] }, 1, 0] },
            },
            closed: {
              $sum: { $cond: [{ $eq: ["$status", "closed"] }, 1, 0] },
            },
            paused: {
              $sum: { $cond: [{ $eq: ["$status", "paused"] }, 1, 0] },
            },
          },
        },
      ]),

      // 2. Application counts by status
      Application.aggregate([
        { $match: { companyId } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            pending: {
              $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
            },
            shortlisted: {
              $sum: { $cond: [{ $eq: ["$status", "shortlisted"] }, 1, 0] },
            },
            ai_interview_scheduled: {
              $sum: {
                $cond: [{ $eq: ["$status", "ai_interview_scheduled"] }, 1, 0],
              },
            },
            ai_interview_complete: {
              $sum: {
                $cond: [{ $eq: ["$status", "ai_interview_complete"] }, 1, 0],
              },
            },
            ai_shortlisted: {
              $sum: {
                $cond: [{ $eq: ["$status", "ai_shortlisted"] }, 1, 0],
              },
            },
            ai_rejected: {
              $sum: { $cond: [{ $eq: ["$status", "ai_rejected"] }, 1, 0] },
            },
            accepted: {
              $sum: { $cond: [{ $eq: ["$status", "accepted"] }, 1, 0] },
            },
            rejected: {
              $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] },
            },
          },
        },
      ]),

      // 3. Interview counts by status
      Interview.aggregate([
        { $match: { companyId } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            pending: {
              $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
            },
            in_progress: {
              $sum: { $cond: [{ $eq: ["$status", "in_progress"] }, 1, 0] },
            },
            completed: {
              $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] },
            },
            analyzed: {
              $sum: { $cond: [{ $eq: ["$status", "analyzed"] }, 1, 0] },
            },
          },
        },
      ]),

      // 4. Recent 5 applications
      Application.find({ companyId })
        .sort({ createdAt: -1 })
        .limit(5)
        .populate("jobId", "title")
        .select(
          "applicantName applicantEmail status createdAt aiResumeToJobAnalysis",
        ),

      // 5. Recent 5 jobs
      Jobs.find({ companyId })
        .sort({ createdAt: -1 })
        .limit(5)
        .select("title status totalApplicants createdAt"),

      // 6. Chart data — jobs with their application counts
      Jobs.aggregate([
        { $match: { companyId } },
        {
          $lookup: {
            from: "applications",
            localField: "_id",
            foreignField: "jobId",
            as: "applications",
          },
        },
        {
          $lookup: {
            from: "interviews",
            localField: "_id",
            foreignField: "jobId",
            as: "interviews",
          },
        },
        {
          $project: {
            title: 1,
            status: 1,
            applicationCount: { $size: "$applications" },
            interviewCount: { $size: "$interviews" },
            completedInterviews: {
              $size: {
                $filter: {
                  input: "$interviews",
                  cond: {
                    $in: ["$$this.status", ["completed", "analyzed"]],
                  },
                },
              },
            },
          },
        },
        { $sort: { applicationCount: -1 } },
        { $limit: 20 },
      ]),

      // 7. Applications grouped by status for pie chart
      Application.aggregate([
        { $match: { companyId } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),

      // 8. Interviews grouped by status for pie chart
      Interview.aggregate([
        { $match: { companyId } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),

      // 9. Applications over last 30 days for line chart
      Application.aggregate([
        {
          $match: {
            companyId,
            createdAt: {
              $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
            },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
    ]);

    const defaultStats = (arr, defaults) => arr[0] || defaults;

    sendSuccessRes(res, 200, "Company dashboard fetched successfully", {
      stats: {
        jobs: defaultStats(jobStats, {
          total: 0,
          published: 0,
          draft: 0,
          closed: 0,
          paused: 0,
        }),
        applications: defaultStats(applicationStats, {
          total: 0,
          pending: 0,
          shortlisted: 0,
          ai_interview_scheduled: 0,
          ai_interview_complete: 0,
          ai_shortlisted: 0,
          ai_rejected: 0,
          accepted: 0,
          rejected: 0,
        }),
        interviews: defaultStats(interviewStats, {
          total: 0,
          pending: 0,
          in_progress: 0,
          completed: 0,
          analyzed: 0,
        }),
      },
      charts: {
        jobsWithApplications: jobsWithApplicationCounts,
        applicationsByStatus,
        interviewsByStatus,
        applicationsOverTime,
      },
      recent: {
        applications: recentApplications,
        jobs: recentJobs,
      },
      company: {
        name: company.name,
        industry: company.industry,
        size: company.size,
      },
    });
  } catch (error) {
    console.error("Error in getCompanyDashboard controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch company dashboard");
  }
};

// ─── Super Admin Dashboard — platform-wide overview ───
const getSuperAdminDashboard = async (req, res) => {
  try {
    const [
      platformStats,
      applicationsByStatus,
      interviewsByStatus,
      jobsByStatus,
      recentUsers,
      recentApplications,
      topCompanies,
      applicationsOverTime,
    ] = await Promise.all([
      // 1. Platform-wide counts
      Promise.all([
        User.countDocuments(),
        Company.countDocuments(),
        Jobs.countDocuments(),
        Application.countDocuments(),
        Interview.countDocuments(),
      ]).then(([users, companies, jobs, applications, interviews]) => ({
        users,
        companies,
        jobs,
        applications,
        interviews,
      })),

      // 2. Applications by status
      Application.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),

      // 3. Interviews by status
      Interview.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),

      // 4. Jobs by status
      Jobs.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),

      // 5. Recent 10 users
      User.find()
        .sort({ createdAt: -1 })
        .limit(10)
        .select("name email role createdAt lastLogin"),

      // 6. Recent 10 applications
      Application.find()
        .sort({ createdAt: -1 })
        .limit(10)
        .populate("jobId", "title")
        .populate("companyId", "name")
        .select("applicantName applicantEmail status createdAt"),

      // 7. Top companies by application count
      Application.aggregate([
        {
          $group: {
            _id: "$companyId",
            applicationCount: { $sum: 1 },
          },
        },
        { $sort: { applicationCount: -1 } },
        { $limit: 10 },
        {
          $lookup: {
            from: "companies",
            localField: "_id",
            foreignField: "_id",
            as: "company",
          },
        },
        { $unwind: { path: "$company", preserveNullAndEmptyArrays: true } },
        {
          $project: {
            companyName: "$company.name",
            applicationCount: 1,
          },
        },
      ]),

      // 8. Applications over last 30 days
      Application.aggregate([
        {
          $match: {
            createdAt: {
              $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
            },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
    ]);

    sendSuccessRes(res, 200, "Super admin dashboard fetched successfully", {
      platformStats,
      charts: {
        applicationsByStatus,
        interviewsByStatus,
        jobsByStatus,
        applicationsOverTime,
        topCompanies,
      },
      recent: {
        users: recentUsers,
        applications: recentApplications,
      },
    });
  } catch (error) {
    console.error("Error in getSuperAdminDashboard controller:", error);
    sendErrorRes(res, 500, error, "Failed to fetch super admin dashboard");
  }
};

export { getCompanyDashboard, getSuperAdminDashboard };
