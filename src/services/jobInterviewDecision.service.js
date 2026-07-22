// Accepts or rejects job applications after AI interview using dual score thresholds.

import Application from "../models/Application.js";
import Interview from "../models/Interview.js";
import Company from "../models/Company.js";
import {
  sendOfferEmail,
  sendRejectionWithReportEmail,
} from "./mail.service.js";

const PASS_SCORE = 70;
const PASS_RESUME_MATCH = 70;

/**
 * Live interview score is the dominant signal.
 * - Strong interview (>= PASS_SCORE): pass regardless of resume match.
 * - Borderline interview (50 to PASS_SCORE-1): resume must corroborate.
 * - Weak interview (< 50): fail regardless of resume match.
 * This is intentionally NOT a simple AND — a strong live performance
 * should not be vetoed by a low resume-match score alone.
 */
export const isJobInterviewPassed = (overallScore, resumeMatch) => {
  if (overallScore >= PASS_SCORE) return true;
  if (overallScore >= 50 && overallScore < PASS_SCORE) {
    return resumeMatch >= PASS_RESUME_MATCH;
  }
  return false;
};

export const handleJobInterviewDecision = async ({
  applicationId,
  interviewId,
  overallScore,
  summary,
  needsHumanReview = false,
}) => {
  const application = await Application.findById(applicationId).populate(
    "jobId",
    "title description",
  );
  if (!application) return;

  const resumeMatch =
    application.aiResumeToJobAnalysis?.jobMatchScore ?? 0;

  if (needsHumanReview) {
    application.status = "pending_human_review";
    await application.save();
    return { passed: false, resumeMatch, overallScore, needsHumanReview: true };
  }

  const passed = isJobInterviewPassed(overallScore, resumeMatch);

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
        `Interview score ${overallScore}/100, resume match ${resumeMatch}/100.`,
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

  return { passed, resumeMatch, overallScore, needsHumanReview: false };
};
