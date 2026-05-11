import fs from "fs";
import Jobs from "../models/Jobs.js";
import Application from "../models/Application.js";
import Interview from "../models/Interview.js";
import AiSettings from "../models/AiSettings.js";
import InterviewConversation from "../models/InterviewConversation.js";
import { aiResumeAnalysis } from "../services/AiResumeAnalyser.js";
import { generateConversationAnalysis } from "../services/AiInterviewConversation.js";
import { recalculateAndSaveProfileScore } from "../utils/candidateProfileUtils.js";
import Candidate from "../models/Candidate.js";

/**
 * Resume Analysis Processor
 */
export async function processResumeAnalysis({ applicationId, jobId, resume }) {
  try {
    const existingJob = await Jobs.findById(jobId);

    if (!existingJob) {
      throw new Error(`Job not found for ID: ${jobId}`);
    }

    let extractedText = "";

    if (resume) {
      try {
        const fileBuffer = fs.readFileSync(resume);

        const { default: pdfParse } =
          await import("pdf-parse/lib/pdf-parse.js");

        const pdfData = await pdfParse(fileBuffer);

        extractedText = pdfData.text;

        console.log(
          `[JobProcessor] ✅ PDF parsed | chars extracted: ${extractedText.length}`,
        );
      } catch (pdfError) {
        console.error("[JobProcessor] PDF parse failed:", pdfError.message);

        await Application.findByIdAndUpdate(applicationId, {
          $set: {
            analysisResume: "failed",
          },
        });

        return;
      }
    }

    const aiData = await aiResumeAnalysis(
      existingJob.title,
      existingJob.description,
      existingJob.experienceLevel,
      existingJob.skills,
      extractedText,
    );

    await Application.findByIdAndUpdate(applicationId, {
      $set: {
        analysisResume: "completed",
        extractedSkills: aiData.extractedSkills,
        extractedExperience: aiData.extractedExperience,
        experienceLevel: aiData.experienceLevel,

        "aiResumeToJobAnalysis.aiScore": aiData.aiResumeToJobAnalysis.aiScore,

        "aiResumeToJobAnalysis.jobRelevanceScore":
          aiData.aiResumeToJobAnalysis.jobRelevanceScore,

        "aiResumeToJobAnalysis.jobMatchScore":
          aiData.aiResumeToJobAnalysis.jobMatchScore,
      },
    });

    console.log(
      `[JobProcessor] ✅ Application ${applicationId} enriched with AI scores`,
    );
  } catch (error) {
    console.error("[JobProcessor] Resume analysis error:", error.message);

    try {
      await Application.findByIdAndUpdate(applicationId, {
        $set: {
          analysisResume: "failed",
        },
      });
    } catch (_) {}
  }
}

/**
 * Final Interview Analysis Processor
 */
export async function processFinalAnalysis({ interviewId }) {
  try {
    const interview = await Interview.findById(interviewId)
      .populate("jobId", "title description experienceLevel skills")
      .populate("companyId", "name");

    if (!interview) {
      console.error(`[JobProcessor] Interview not found: ${interviewId}`);
      return;
    }

    console.log("Interview Type:", interview.interviewType);
    console.log("CompanyId:", interview.companyId);
    console.log("JobId:", interview.jobId);

    const conversation = await InterviewConversation.findOne({
      interviewId,
    });

    if (!conversation || conversation.messages.length === 0) {
      console.error(
        `[JobProcessor] No conversation found for interview: ${interviewId}`,
      );
      return;
    }

    let aiSettings = null;

    /**
     * Only load company AI settings
     * for job-specific interviews
     */
    if (interview.interviewType === "job_specific") {
      if (!interview.companyId) {
        console.error(
          `[JobProcessor] Missing companyId for job-specific interview: ${interviewId}`,
        );
        return;
      }

      const companyId = interview.companyId._id || interview.companyId;

      aiSettings = await AiSettings.findOne({
        companyId,
      });
    }

    /**
     * Safe job handling
     */
    const job = interview.jobId || {};

    /**
     * Generate AI interview analysis
     */
    const analysisData = await generateConversationAnalysis({
      candidateName: interview.candidateName,

      jobTitle: job.title || "General Interview",

      experienceLevel: job.experienceLevel || null,

      messages: conversation.messages,

      settings: aiSettings?.finalAnalyser || null,
    });

    /**
     * Save analysis into Interview
     */
    interview.aiAnalysis = {
      overallScore: analysisData.overallScore,
      communicationScore: analysisData.communicationScore,

      technicalScore: analysisData.technicalScore,

      summary: analysisData.summary,

      strengths: analysisData.strengths || [],

      weaknesses: analysisData.weaknesses || [],

      greenFlags: analysisData.greenFlags || [],

      redFlags: analysisData.redFlags || [],

      recommendation: analysisData.recommendation,

      analyzedAt: new Date(),
    };

    interview.status = "analyzed";

    await interview.save();

    console.log(
      `[JobProcessor] ✅ Analysis saved | interview: ${interviewId} | score: ${analysisData.overallScore}`,
    );

    /**
     * GENERAL INTERVIEW FLOW
     */
    if (interview.interviewType === "general") {
      const score = analysisData.overallScore || 0;

      const passed = score >= 15;

      const updateData = {
        "generalInterview.status": passed ? "passed" : "failed",

        "generalInterview.score": score,

        "generalInterview.completedAt": new Date(),

        hasTakenGeneralInterview: true,
      };

      if (!interview.candidateId) {
        console.error(
          `[JobProcessor] Missing candidateId for general interview: ${interviewId}`,
        );
        return;
      }

      await Candidate.findByIdAndUpdate(interview.candidateId, {
        $set: updateData,
      });

      /**
       * Recalculate candidate profile score
       */
      try {
        await recalculateAndSaveProfileScore(interview.candidateId);
      } catch (scoreErr) {
        console.error(
          "[JobProcessor] Profile score recalculation failed:",
          scoreErr.message,
        );
      }

      console.log(
        `[JobProcessor] ✅ General interview completed for candidate ${interview.candidateId} | status: ${
          passed ? "passed" : "failed"
        } | score: ${score}`,
      );

      return;
    }

    /**
     * JOB-SPECIFIC FLOW
     */

    const autoReject = aiSettings?.finalAnalyser?.autoReject !== false;

    const autoRejectThreshold =
      aiSettings?.finalAnalyser?.autoRejectThreshold ?? 30;

    const autoShortlistThreshold =
      aiSettings?.finalAnalyser?.autoShortlistThreshold ?? 70;

    const score = analysisData.overallScore || 0;

    let newStatus = "ai_interview_complete";

    if (autoReject && score < autoRejectThreshold) {
      newStatus = "ai_rejected";
    } else if (score >= autoShortlistThreshold) {
      newStatus = "ai_shortlisted";
    }

    const rejectionReason =
      newStatus === "ai_rejected"
        ? analysisData.summary || "Did not meet requirements"
        : null;

    /**
     * Update Application
     */
    if (!interview.applicationId) {
      console.error(
        `[JobProcessor] Missing applicationId for interview: ${interviewId}`,
      );
      return;
    }

    await Application.findByIdAndUpdate(interview.applicationId, {
      $set: {
        status: newStatus,

        "aiFinalInterviewAnalysis.matchScore": analysisData.matchScore || score,

        "aiFinalInterviewAnalysis.summary": analysisData.summary,

        "aiFinalInterviewAnalysis.strengths": analysisData.strengths || [],

        "aiFinalInterviewAnalysis.weaknesses": analysisData.weaknesses || [],

        "aiFinalInterviewAnalysis.greenFlags": analysisData.greenFlags || [],

        "aiFinalInterviewAnalysis.redFlags": analysisData.redFlags || [],

        "aiFinalInterviewAnalysis.analyzedAt": new Date(),

        "aiFinalInterviewAnalysis.recommendation": analysisData.recommendation,

        "aiFinalInterviewAnalysis.aiRejectionReason": rejectionReason,
      },
    });

    console.log(
      `[JobProcessor] ✅ Application ${interview.applicationId} → ${newStatus}`,
    );
  } catch (error) {
    console.error("[JobProcessor] Final analysis error:", error);
  }
}
