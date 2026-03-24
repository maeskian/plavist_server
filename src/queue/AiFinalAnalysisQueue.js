import { Worker } from "bullmq";
import Interview from "../models/Interview.js";
import Application from "../models/Application.js";
import AiSettings from "../models/AiSettings.js";
import InterviewConversation from "../models/InterviewConversation.js";
import { generateConversationAnalysis } from "../services/AiInterviewConversation.js";

const connection = { host: "127.0.0.1", port: 6379 };

const worker = new Worker(
  "ai-final-analysis-queue",

  async (job) => {
    if (job.name !== "generate-final-analysis") return;

    const { interviewId } = job.data;

    const interview = await Interview.findById(interviewId)
      .populate("jobId", "title description experienceLevel skills")
      .populate("companyId", "name");

    if (!interview) {
      console.error(
        `[FinalAnalysisWorker] Interview not found: ${interviewId}`,
      );
      return;
    }

    const conversation = await InterviewConversation.findOne({
      interviewId: interviewId,
    });

    if (!conversation || conversation.messages.length === 0) {
      console.error(
        `[FinalAnalysisWorker] No conversation found for interview: ${interviewId}`,
      );
      return;
    }

    // Load AI settings for final analyser
    const aiSettings = await AiSettings.findOne({
      companyId: interview.companyId._id || interview.companyId,
    });

    const job_ = interview.jobId;

    const analysisData = await generateConversationAnalysis({
      candidateName: interview.candidateName,
      jobTitle: job_.title,
      experienceLevel: job_.experienceLevel,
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
      `[FinalAnalysisWorker] ✅ Analysis saved | interview: ${interviewId} | recommendation: ${analysisData.recommendation}`,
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
      `[FinalAnalysisWorker] ✅ Application ${interview.applicationId} status → ${newStatus}`,
    );
  },
  { connection },
);

worker.on("active", (job) => {
  console.log(
    `[FinalAnalysisWorker] 🔄 Started job "${job.name}" | id: ${job.id}`,
  );
});

worker.on("completed", (job) => {
  console.log(
    `[FinalAnalysisWorker] ✅ Completed job "${job.name}" | id: ${job.id}`,
  );
});

worker.on("failed", (job, err) => {
  console.error(
    `[FinalAnalysisWorker] ❌ Failed job "${job?.name}" | id: ${job?.id} | reason: ${err.message}`,
  );
});

export default worker;
