// Accepts or rejects job applications after AI interview using dual score thresholds.

import Application from "../models/Application.js";
import Interview from "../models/Interview.js";
import Jobs from "../models/Jobs.js";
import Company from "../models/Company.js";
import {
  sendOfferEmail,
  sendRejectionWithReportEmail,
} from "./mail.service.js";

const PASS_SCORE = 70;
const PASS_RESUME_MATCH = 70;

export const handleJobInterviewDecision = async ({
  applicationId,
  interviewId,
  overallScore,
  summary,
}) => {
  const application = await Application.findById(applicationId).populate(
    "jobId",
    "title description",
  );
  if (!application) return;

  const resumeMatch =
    application.aiResumeToJobAnalysis?.jobMatchScore ?? 0;
  const passed =
    overallScore >= PASS_SCORE && resumeMatch >= PASS_RESUME_MATCH;

  const job = application.jobId;
  const company = await Company.findById(application.companyId);
  const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
  const reportUrl = `${frontendUrl}/applications/${applicationId}/analysis`;

  if (passed) {
    application.status = "accepted";
    application.rejectedAt = null;
    await application.save();

    try {
      await sendOfferEmail({
        to: application.applicantEmail,
        candidateName: application.applicantName,
        jobTitle: job?.title || "the role",
        companyName: company?.name || "the company",
        offerUrl: `${frontendUrl}/dashboard/candidate`,
      });
    } catch (e) {
      console.error("[Decision] Offer email failed:", e.message);
    }
  } else {
    application.status = "rejected";
    application.rejectedAt = new Date();
    application.aiFinalInterviewAnalysis = {
      ...application.aiFinalInterviewAnalysis,
      aiRejectionReason:
        summary ||
        `Interview score ${overallScore}/100, resume match ${resumeMatch}/100. Both need >= ${PASS_SCORE}.`,
    };
    await application.save();

    try {
      await sendRejectionWithReportEmail({
        to: application.applicantEmail,
        candidateName: application.applicantName,
        jobTitle: job?.title || "the role",
        reportUrl,
        summary:
          summary ||
          `Your interview score was ${overallScore}/100 and resume match was ${resumeMatch}/100.`,
      });
    } catch (e) {
      console.error("[Decision] Rejection email failed:", e.message);
    }
  }

  if (interviewId) {
    await Interview.findByIdAndUpdate(interviewId, {
      $set: { "aiAnalysis.decision": passed ? "pass" : "fail" },
    });
  }

  return { passed, resumeMatch, overallScore };
};
