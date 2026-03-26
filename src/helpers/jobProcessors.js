import fs from "fs";
import Jobs from "../models/Jobs.js";
import Application from "../models/Application.js";
import Interview from "../models/Interview.js";
import AiSettings from "../models/AiSettings.js";
import InterviewConversation from "../models/InterviewConversation.js";
import { aiResumeAnalysis } from "../services/AiResumeAnalyser.js";
import { generateConversationAnalysis } from "../services/AiInterviewConversation.js";

/**
 * Processes resume AI analysis inline (extracted from AiResumeAnalysisQueue worker).
 * Parses the resume PDF, runs AI analysis, and updates the Application document.
 */
export async function processResumeAnalysis({ applicationId, jobId, resume }) {
  try {
    const existingJob = await Jobs.findById(jobId);
    if (!existingJob) {
      throw new Error("Job not found for Job ID: " + jobId);
    }

    let extractedText = "";

    if (resume) {
      try {
        const fileBuffer = fs.readFileSync(resume);
        // Dynamic import avoids pdf-parse's CJS init code crashing Vercel cold starts
        const { default: pdfParse } = await import("pdf-parse");
        const pdfData = await pdfParse(fileBuffer);
        extractedText = pdfData.text;
        console.log(
          `[JobProcessor] ✅ PDF parsed | chars extracted: ${extractedText.length}`,
        );
      } catch (pdfError) {
        console.error(
          "[JobProcessor] PDF parse failed (non-critical):",
          pdfError.message,
        );
        await Application.findByIdAndUpdate(applicationId, {
          $set: { analysisResume: "failed" },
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
        $set: { analysisResume: "failed" },
      });
    } catch (_) {}
  }
}

/**
 * Processes final interview analysis inline (extracted from AiFinalAnalysisQueue worker).
 * Generates conversational analysis, updates Interview + Application documents.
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

    const conversation = await InterviewConversation.findOne({
      interviewId: interviewId,
    });

    if (!conversation || conversation.messages.length === 0) {
      console.error(
        `[JobProcessor] No conversation found for interview: ${interviewId}`,
      );
      return;
    }

    const aiSettings = await AiSettings.findOne({
      companyId: interview.companyId._id || interview.companyId,
    });

    const job = interview.jobId;

    const analysisData = await generateConversationAnalysis({
      candidateName: interview.candidateName,
      jobTitle: job.title,
      experienceLevel: job.experienceLevel,
      messages: conversation.messages,
      settings: aiSettings?.finalAnalyser || null,
    });

    // Write analysis into Interview document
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
      `[JobProcessor] ✅ Analysis saved | interview: ${interviewId} | recommendation: ${analysisData.recommendation}`,
    );

    // Update Application with final analysis and status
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

    await Application.findByIdAndUpdate(interview.applicationId, {
      $set: {
        status: newStatus,
        "aiFinalInterviewAnalysis.matchScore":
          analysisData.matchScore || analysisData.overallScore,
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
      `[JobProcessor] ✅ Application ${interview.applicationId} status → ${newStatus}`,
    );
  } catch (error) {
    console.error("[JobProcessor] Final analysis error:", error.message);
  }
}
