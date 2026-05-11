import Candidate from "../models/Candidate.js"; // add this import
import { recalculateAndSaveProfileScore } from "../utils/candidateProfileUtils.js"; // adjust path if needed
import { generateConversationAnalysis } from "./AiInterviewConversation.js";

export async function processFinalAnalysis({ interviewId }) {
  try {
    const interview = await Interview.findById(interviewId)
      .populate("jobId", "title description experienceLevel skills")
      .populate("companyId", "name");

    if (!interview) {
      console.error(`[JobProcessor] Interview not found: ${interviewId}`);
      return;
    }

    const conversation = await InterviewConversation.findOne({ interviewId });
    if (!conversation || conversation.messages.length === 0) {
      console.error(
        `[JobProcessor] No conversation for interview: ${interviewId}`,
      );
      return;
    }

    let aiSettings = null;

    // Only fetch company AI settings for job-specific interviews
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

    const job = interview.jobId;

    const analysisData = await generateConversationAnalysis({
      candidateName: interview.candidateName,
      jobTitle: job?.title || "General Interview",
      experienceLevel: job?.experienceLevel || null,
      messages: conversation.messages,
      settings: aiSettings?.finalAnalyser || null,
    });

    // Save analysis into Interview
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

    // ─────────────────────────────────────────────────────────────────────
    // BRANCH: GENERAL INTERVIEW vs JOB-SPECIFIC
    // ─────────────────────────────────────────────────────────────────────
    if (interview.interviewType === "general") {
      const score = analysisData.overallScore || 0;
      const passed = score >= 15; // your threshold

      // Update Candidate
      const updateData = {
        "generalInterview.status": passed ? "passed" : "failed",
        "generalInterview.score": score,
        "generalInterview.completedAt": new Date(),
        hasTakenGeneralInterview: true,
      };

      await Candidate.findByIdAndUpdate(interview.candidateId, {
        $set: updateData,
      });

      // Give profile score boost
      try {
        await recalculateAndSaveProfileScore(interview.candidateId);
        // Optional: you can also add extra points here if score is high
      } catch (scoreErr) {
        console.error(
          "[JobProcessor] Profile score recalculation failed:",
          scoreErr.message,
        );
      }

      console.log(
        `[JobProcessor] ✅ General interview completed for candidate ${interview.candidateId} | status: ${passed ? "passed" : "failed"} | score: ${score}`,
      );
      return; // done for general
    }

    // ─────────────────────────────────────────────────────────────────────
    // EXISTING JOB-SPECIFIC / APPLICATION FLOW (keep as is)
    // ─────────────────────────────────────────────────────────────────────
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
    console.error("[JobProcessor] Final analysis error:", error.message);
  }
}
