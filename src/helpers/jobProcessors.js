// BullMQ job handlers for resume analysis, final interview scoring, and mentor reports.

import Jobs from "../models/Jobs.js";
import { resolveFileBuffer } from "../utils/fileStorage.utils.js";
import { withTimeout } from "../utils/asyncTimeout.utils.js";
import Application from "../models/Application.js";
import Interview from "../models/Interview.js";
import AiSettings from "../models/AiSettings.js";
import InterviewSession from "../models/InterviewSession.js";
import { aiResumeAnalysis, aiResumeTrustAnalysis } from "../services/AiResumeAnalyser.js";
import ApplicationAnalysis from "../models/ApplicationAnalysis.js";
import Company from "../models/Company.js";
import {
  generateConversationAnalysis,
} from "../services/AiInterviewConversation.js";
import {
  handleJobInterviewDecision,
  isJobInterviewPassed,
} from "../services/jobInterviewDecision.service.js";
import {
  generateCandidateMentorAnalysis,
  getMentorAnalysisPolicy,
  isMentorReportIncomplete,
} from "../services/AiCandidateMentorAnalysis.service.js";
import {
  GENERAL_PASS_SCORE,
  SKILL_PASS_TECH_SCORE,
} from "./mentorAnalysis.constants.js";
import { emailQueue } from "./queues.js";
import {
  sessionToConversationMessages,
  sessionCodeTasksSummary,
} from "../utils/interviewSessionMessages.utils.js";
import {
  assertCanRunResumeAnalysis,
  incrementResumeAnalysisUsage,
} from "../services/subscription.service.js";

export async function deriveInterviewPassOutcome(interview) {
  const overallScore = interview.aiAnalysis?.overallScore ?? 0;

  if (interview.interviewType === "general") {
    return {
      passed: overallScore >= GENERAL_PASS_SCORE,
      overallScore,
    };
  }

  if (interview.interviewType === "skill_based") {
    const techScore = interview.aiAnalysis?.technicalScore ?? overallScore;
    return {
      passed: techScore >= SKILL_PASS_TECH_SCORE,
      overallScore: techScore,
    };
  }

  let resumeMatch = 0;
  if (interview.applicationId) {
    const application = await Application.findById(interview.applicationId);
    resumeMatch = application?.aiResumeToJobAnalysis?.jobMatchScore ?? 0;
  }
  const passed = interview.applicationId
    ? isJobInterviewPassed(overallScore, resumeMatch)
    : isJobInterviewPassed(overallScore, 0);
  return { passed, overallScore };
}

export async function ensureCandidateMentorAnalysis(interview) {
  const mentorStatus = interview.candidateMentorAnalysis?.status;

  if (mentorStatus === "pending" || mentorStatus === "processing") {
    return false;
  }

  const readyButIncomplete =
    mentorStatus === "ready" &&
    isMentorReportIncomplete(interview.candidateMentorAnalysis?.report);

  if (mentorStatus === "skipped") {
    return false;
  }

  if (mentorStatus === "ready" && !readyButIncomplete) {
    return false;
  }

  if (interview.status === "completed") {
    processFinalAnalysis({ interviewId: interview._id.toString() }).catch(
      (err) =>
        console.error(
          `[MentorAnalysis] Backfill final analysis ${interview._id}:`,
          err.message,
        ),
    );
    return true;
  }

  if (interview.status !== "analyzed" && !readyButIncomplete) {
    return false;
  }

  const outcome = await deriveInterviewPassOutcome(interview);
  const policy = getMentorAnalysisPolicy({
    interviewType: interview.interviewType,
    passed: outcome.passed,
    overallScore: outcome.overallScore,
  });

  if (!policy.shouldGenerate) {
    await Interview.findByIdAndUpdate(interview._id, {
      $set: { "candidateMentorAnalysis.status": "skipped" },
    });
    return false;
  }

  await Interview.findByIdAndUpdate(interview._id, {
    $set: {
      "candidateMentorAnalysis.status": "pending",
      "candidateMentorAnalysis.unlockPriceInr": policy.unlockPriceInr,
      "candidateMentorAnalysis.requiresPayment": policy.requiresPayment,
      "candidateMentorAnalysis.isUnlocked": policy.isUnlocked,
      "candidateMentorAnalysis.hideOutcome": policy.hideOutcome,
    },
  });

  const { mentorAnalysisQueue } = await import("./queues.js");
  await mentorAnalysisQueue.add("generate-mentor-analysis", {
    interviewId: interview._id.toString(),
    passed: outcome.passed,
    overallScore: outcome.overallScore,
  });
  return true;
}

export async function processResumeAnalysis({ applicationId, jobId, resume }) {
  const logPrefix = `[JobProcessor] resume ${applicationId}`;
  try {
    console.log(`${logPrefix} — start`);
    const existingJob = await Jobs.findById(jobId);
    if (!existingJob) {
      throw new Error(`Job not found for ID: ${jobId}`);
    }

    const quotaCheck = await assertCanRunResumeAnalysis(existingJob.companyId);
    if (!quotaCheck.allowed) {
      console.warn(
        `${logPrefix} — resume analysis quota exceeded for company ${existingJob.companyId}`,
      );
      await Application.findByIdAndUpdate(applicationId, {
        $set: { analysisResume: "quota_exceeded" },
      });
      return;
    }

    let extractedText = "";
    if (resume) {
      try {
        console.log(`${logPrefix} — fetching PDF from storage`);
        const fileBuffer = await resolveFileBuffer(resume);
        const { default: pdfParse } =
          await import("pdf-parse/lib/pdf-parse.js");
        const pdfData = await pdfParse(fileBuffer);
        extractedText = pdfData.text || "";
        console.log(
          `${logPrefix} — PDF parsed (${extractedText.length} chars)`,
        );
      } catch (pdfError) {
        console.error(`${logPrefix} — PDF failed:`, pdfError.message);
        await Application.findByIdAndUpdate(applicationId, {
          $set: { analysisResume: "failed" },
        });
        return;
      }
    }

    if (!extractedText.trim()) {
      console.warn(`${logPrefix} — empty resume text, marking failed`);
      await Application.findByIdAndUpdate(applicationId, {
        $set: { analysisResume: "failed" },
      });
      return;
    }

    console.log(`${logPrefix} — calling Gemini`);
    const aiData = await withTimeout(
      aiResumeAnalysis(
        existingJob.title,
        existingJob.description,
        existingJob.experienceLevel,
        existingJob.skills,
        extractedText,
      ),
      120_000,
      "Resume AI analysis",
    );

    const analysis = aiData.aiResumeToJobAnalysis || {};
    const method = aiData.analysisMethod || "ai";

    const existingApp =
      await Application.findById(applicationId).select("extractedSkills");
    const mergedSkills = [
      ...new Set(
        [
          ...(existingApp?.extractedSkills || []),
          ...(aiData.extractedSkills || []),
        ]
          .map((s) => String(s).toLowerCase().trim())
          .filter(Boolean),
      ),
    ];

    await Application.findByIdAndUpdate(applicationId, {
      $set: {
        analysisResume: "completed",
        extractedSkills: mergedSkills,
        extractedExperience: aiData.extractedExperience || "",
        experienceLevel: aiData.experienceLevel || existingJob.experienceLevel,
        "aiResumeToJobAnalysis.aiScore": analysis.aiScore ?? 0,
        "aiResumeToJobAnalysis.jobRelevanceScore":
          analysis.jobRelevanceScore ?? 0,
        "aiResumeToJobAnalysis.jobMatchScore": analysis.jobMatchScore ?? 0,
      },
    });
    await incrementResumeAnalysisUsage(existingJob.companyId);

    console.log(`${logPrefix} — trust analysis`);
    const company = await Company.findById(existingJob.companyId).select(
      "name size industry description",
    );
    const trust = await withTimeout(
      aiResumeTrustAnalysis({
        resumeText: extractedText,
        jobTitle: existingJob.title,
        jobDescription: existingJob.description,
        jobSkills: existingJob.skills,
        companyName: company?.name,
        companySize: company?.size,
        companyIndustry: company?.industry,
        companyDescription: company?.description,
      }),
      120_000,
      "Resume trust analysis",
    );
    await ApplicationAnalysis.findOneAndUpdate(
      { applicationId },
      {
        applicationId,
        impactScore: trust.impactScore,
        progressionScore: trust.progressionScore,
        skillDepthScore: trust.skillDepthScore,
        environmentFitScore: trust.environmentFitScore,
        credibilityScore: trust.credibilityScore,
        overallTrustScore: trust.overallTrustScore,
        executiveSummary: trust.executiveSummary,
      },
      { upsert: true, returnDocument: "after" },
    );
    console.log(
      `${logPrefix} — trust saved overall=${trust.overallTrustScore}`,
    );

    console.log(
      `${logPrefix} — completed (${method}) scores: match=${analysis.jobMatchScore} ai=${analysis.aiScore}`,
    );
  } catch (error) {
    console.error(`${logPrefix} — error:`, error.message);
    await Application.findByIdAndUpdate(applicationId, {
      $set: { analysisResume: "failed" },
    }).catch(() => {});
    throw error; // BullMQ retries the job
  }
}

export async function processStageAnalysis({ sessionId }) {
  try {
    const session = await InterviewSession.findById(sessionId);
    if (!session) {
      console.error(`[JobProcessor] Stage session not found: ${sessionId}`);
      return;
    }
    if (session.aiAnalysis?.analyzedAt) return;

    const interview = await Interview.findById(session.interviewId)
      .populate(
        "jobId",
        "title description experienceLevel skills mode workType type",
      )
      .populate("companyId", "name");
    if (!interview) {
      console.error(
        `[JobProcessor] Interview not found for session: ${sessionId}`,
      );
      return;
    }

    const messages = sessionToConversationMessages(session);
    if (!messages.length) {
      console.error(`[JobProcessor] No turns for stage session: ${sessionId}`);
      return;
    }

    let aiSettings = null;
    if (interview.companyId) {
      const companyId = interview.companyId._id || interview.companyId;
      aiSettings = await AiSettings.findOne({ companyId });
    }

    const job = interview.jobId || {};
    const analysisData = await generateConversationAnalysis({
      candidateName: interview.candidateName,
      jobTitle: job.title || "Interview",
      experienceLevel: job.experienceLevel || null,
      messages,
      settings: aiSettings?.finalAnalyser || null,
      skills: Array.isArray(job.skills) ? job.skills : [],
      jobDescription: job.description || "",
      jobMode: job.mode || "",
      jobWorkType: job.workType || "",
      jobType: job.type || "",
      codeTasksSummary: sessionCodeTasksSummary(session),
      interviewType: session.stageType || "",
    });

    session.aiAnalysis = {
      overallScore: analysisData.overallScore,
      communicationScore: analysisData.communicationScore,
      technicalScore: analysisData.technicalScore,
      summary: analysisData.summary,
      strengths: analysisData.strengths || [],
      weaknesses: analysisData.weaknesses || [],
      greenFlags: analysisData.greenFlags || [],
      redFlags: analysisData.redFlags || [],
      followUpQuestions: analysisData.followUpQuestions || [],
      needsHumanReview: analysisData.needsHumanReview || false,
      recommendation: analysisData.recommendation,
      feedback: analysisData.feedback || "",
      analyzedAt: new Date(),
    };
    await session.save();
  } catch (error) {
    console.error("[JobProcessor] Stage analysis error:", error);
  }
}

export async function processFinalAnalysis({ interviewId }) {
  try {
    const interview = await Interview.findById(interviewId)
      .populate(
        "jobId",
        "title description experienceLevel skills mode workType type",
      )
      .populate("companyId", "name");

    if (!interview) {
      console.error(`[JobProcessor] Interview not found: ${interviewId}`);
      return;
    }

    const sessions = await InterviewSession.find({ interviewId }).sort({
      stageOrder: 1,
    });
    const messages = sessions.flatMap((s) => sessionToConversationMessages(s));
    if (!messages.length) {
      console.error(
        `[JobProcessor] No session turns for interview: ${interviewId}`,
      );
      return;
    }

    const codeTasksSummary = sessions
      .map((s) => sessionCodeTasksSummary(s))
      .filter(Boolean)
      .join("\n\n");

    let aiSettings = null;
    if (interview.companyId) {
      const companyId = interview.companyId._id || interview.companyId;
      aiSettings = await AiSettings.findOne({ companyId });
    }

    const job = interview.jobId || {};
    const analysisData = await generateConversationAnalysis({
      candidateName: interview.candidateName,
      jobTitle: job.title || "Interview",
      experienceLevel: job.experienceLevel || null,
      messages,
      settings: aiSettings?.finalAnalyser || null,
      skills: Array.isArray(job.skills) ? job.skills : [],
      jobDescription: job.description || "",
      jobMode: job.mode || "",
      jobWorkType: job.workType || "",
      jobType: job.type || "",
      codeTasksSummary,
      interviewType: interview.interviewType || "",
    });

    interview.aiAnalysis = {
      overallScore: analysisData.overallScore,
      communicationScore: analysisData.communicationScore,
      technicalScore: analysisData.technicalScore,
      summary: analysisData.summary,
      strengths: analysisData.strengths || [],
      weaknesses: analysisData.weaknesses || [],
      greenFlags: analysisData.greenFlags || [],
      redFlags: analysisData.redFlags || [],
      followUpQuestions: analysisData.followUpQuestions || [],
      needsHumanReview: analysisData.needsHumanReview || false,
      recommendation: analysisData.recommendation,
      feedback: analysisData.feedback || "",
      analyzedAt: new Date(),
    };
    interview.status = "analyzed";
    await interview.save();

    const overallScore = analysisData.overallScore || 0;
    let passed = false;

    if (interview.interviewType === "general") {
      passed = overallScore >= GENERAL_PASS_SCORE;
    } else if (interview.interviewType === "skill_based") {
      const techScore =
        analysisData.technicalScore ?? analysisData.overallScore ?? 0;
      passed = techScore >= SKILL_PASS_TECH_SCORE;
    } else {
      const application = interview.applicationId
        ? await Application.findById(interview.applicationId)
        : null;
      const resumeMatch =
        application?.aiResumeToJobAnalysis?.jobMatchScore ?? 0;
      passed = analysisData.needsHumanReview
        ? false
        : isJobInterviewPassed(overallScore, resumeMatch);

      if (application) {
        await Application.findByIdAndUpdate(interview.applicationId, {
          $set: {
            status: "ai_interview_complete",
            "aiFinalInterviewAnalysis.matchScore":
              analysisData.matchScore || analysisData.overallScore,
            "aiFinalInterviewAnalysis.summary": analysisData.summary,
            "aiFinalInterviewAnalysis.strengths": analysisData.strengths || [],
            "aiFinalInterviewAnalysis.weaknesses":
              analysisData.weaknesses || [],
            "aiFinalInterviewAnalysis.greenFlags":
              analysisData.greenFlags || [],
            "aiFinalInterviewAnalysis.redFlags": analysisData.redFlags || [],
            "aiFinalInterviewAnalysis.analyzedAt": new Date(),
            "aiFinalInterviewAnalysis.recommendation":
              analysisData.recommendation,
          },
        });

        await handleJobInterviewDecision({
          applicationId: interview.applicationId,
          interviewId: interview._id,
          overallScore,
          summary: analysisData.summary,
          needsHumanReview: analysisData.needsHumanReview || false,
        });
      }
    }

    await enqueueCandidateMentorAnalysis({
      interviewId: interview._id.toString(),
      interviewType: interview.interviewType,
      passed,
      overallScore:
        interview.interviewType === "skill_based"
          ? (analysisData.technicalScore ?? overallScore)
          : overallScore,
    });
  } catch (error) {
    console.error("[JobProcessor] Final analysis error:", error);
  }
}

async function enqueueCandidateMentorAnalysis({
  interviewId,
  interviewType,
  passed,
  overallScore,
}) {
  const policy = getMentorAnalysisPolicy({
    interviewType,
    passed,
    overallScore,
  });

  if (!policy.shouldGenerate) {
    await Interview.findByIdAndUpdate(interviewId, {
      $set: { "candidateMentorAnalysis.status": "skipped" },
    });
    return;
  }

  await Interview.findByIdAndUpdate(interviewId, {
    $set: {
      "candidateMentorAnalysis.status": "pending",
      "candidateMentorAnalysis.unlockPriceInr": policy.unlockPriceInr,
      "candidateMentorAnalysis.requiresPayment": policy.requiresPayment,
      "candidateMentorAnalysis.isUnlocked": policy.isUnlocked,
      "candidateMentorAnalysis.hideOutcome": policy.hideOutcome,
    },
  });

  const { mentorAnalysisQueue } = await import("./queues.js");
  await mentorAnalysisQueue.add("generate-mentor-analysis", {
    interviewId,
    passed,
    overallScore,
  });
}

export async function processCandidateMentorAnalysis({
  interviewId,
  passed,
  overallScore,
}) {
  const logPrefix = `[JobProcessor] mentor ${interviewId}`;
  try {
    console.log(`${logPrefix} — start`);

    const interview = await Interview.findById(interviewId)
      .populate("jobId", "title description experienceLevel skills")
      .populate("companyId", "name");

    if (!interview) {
      console.error(`${logPrefix} — interview not found`);
      return;
    }

    const policy = getMentorAnalysisPolicy({
      interviewType: interview.interviewType,
      passed,
      overallScore,
    });

    if (!policy.shouldGenerate) {
      await Interview.findByIdAndUpdate(interviewId, {
        $set: { "candidateMentorAnalysis.status": "skipped" },
      });
      return;
    }

    await Interview.findByIdAndUpdate(interviewId, {
      $set: { "candidateMentorAnalysis.status": "processing" },
    });

    const sessions = await InterviewSession.find({ interviewId }).sort({
      stageOrder: 1,
    });
    const messages = sessions.flatMap((s) => sessionToConversationMessages(s));
    if (!messages.length) {
      throw new Error("No session turns for mentor analysis");
    }

    let aiSettings = null;
    if (interview.companyId) {
      const companyId = interview.companyId._id || interview.companyId;
      aiSettings = await AiSettings.findOne({ companyId });
    }

    const job = interview.jobId || {};
    const skills =
      interview.metadata?.skillsCovered ||
      (Array.isArray(job.skills) ? job.skills : []);

    const codeTasksSummary = sessions
      .map((s) => sessionCodeTasksSummary(s))
      .filter(Boolean)
      .join("\n\n");

    const snapshot = interview.stagesSnapshot || [];
    const stageSessions = sessions.map((s) => ({
      stageLabel: snapshot[s.stageOrder]?.label || s.stageType,
      stageType: s.stageType,
      messages: sessionToConversationMessages(s),
      aiAnalysis: s.aiAnalysis || null,
      codeTasksSummary: sessionCodeTasksSummary(s),
    }));

    const reportData = await generateCandidateMentorAnalysis({
      candidateName: interview.candidateName,
      interviewType: interview.interviewType,
      jobTitle:
        interview.interviewType === "general"
          ? "General Skills Interview"
          : interview.interviewType === "skill_based"
            ? "Skill Assessment Interview"
            : job.title || "Job Interview",
      skills,
      messages,
      stageSessions,
      interviewOverallAnalysis: interview.aiAnalysis || null,
      hideOutcome: policy.hideOutcome,
      jobDescription: job.description || "",
      experienceLevel: job.experienceLevel || "",
      codeTasksSummary,
      settings: aiSettings?.finalAnalyser || null,
    });

    const jobTitle =
      interview.interviewType === "general"
        ? "General Skills Interview"
        : interview.interviewType === "skill_based"
          ? "Skill Assessment Interview"
          : job.title || "Job Interview";

    await Interview.findByIdAndUpdate(interviewId, {
      $set: {
        "candidateMentorAnalysis.status": "ready",
        "candidateMentorAnalysis.generatedAt": new Date(),
        "candidateMentorAnalysis.preview": {
          executiveSummary: reportData.executiveSummary || "",
          highlights: reportData.highlights || [],
        },
        "candidateMentorAnalysis.report": {
          executiveSummary: reportData.executiveSummary || "",
          highlights: reportData.highlights || [],
          overallScore: reportData.overallScore ?? null,
          scoreBreakdown: reportData.scoreBreakdown || {},
          stageFeedback: reportData.stageFeedback || [],
          whatWentWell: reportData.whatWentWell || [],
          areasToImprove: reportData.areasToImprove || [],
          actionPlan: reportData.actionPlan || [],
          learningResources: reportData.learningResources || [],
          practicePrompts: reportData.practicePrompts || [],
          interviewTips: reportData.interviewTips || [],
        },
      },
    });

    const email = interview.candidateEmail;
    if (email) {
      const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";

      await emailQueue.add("send-analysis-ready", {
        to: email,
        userName: interview.candidateName,
        jobTitle,
        dashboardUrl: `${frontendUrl}/candidate/interviews/${interviewId}?tab=analysis`,
        userType: "candidate",
      });
    }
  } catch (error) {
    console.error(`${logPrefix} — error:`, error.message);
    await Interview.findByIdAndUpdate(interviewId, {
      $set: { "candidateMentorAnalysis.status": "failed" },
    }).catch(() => {});
  }
}
