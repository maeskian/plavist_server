import Jobs from "../models/Jobs.js";
import { resolveFileBuffer } from "../utils/fileStorage.utils.js";
import { withTimeout } from "../utils/asyncTimeout.utils.js";
import Application from "../models/Application.js";
import Interview from "../models/Interview.js";
import AiSettings from "../models/AiSettings.js";
import InterviewConversation from "../models/InterviewConversation.js";
import { aiResumeAnalysis } from "../services/AiResumeAnalyser.js";
import { generateConversationAnalysis } from "../services/AiInterviewConversation.js";
import { recalculateAndSaveProfileScore } from "../utils/candidateProfileUtils.js";
import {
  addDays,
  GENERAL_RETRY_DAYS,
  SKILL_RETRY_DAYS,
  markTalentPoolReady,
} from "../utils/candidateProfileStatus.utils.js";
import Candidate from "../models/Candidate.js";
import {
  sendGeneralPassEmail,
  sendGeneralFailEmail,
  sendSkillPassEmail,
  sendSkillFailEmail,
} from "../services/mail.service.js";
import { handleJobInterviewDecision } from "../services/jobInterviewDecision.service.js";

const GENERAL_PASS_SCORE = 60;
const SKILL_PASS_TECH_SCORE = 65;
const JOB_PASS_SCORE = 70;

export async function processResumeAnalysis({ applicationId, jobId, resume }) {
  const logPrefix = `[JobProcessor] resume ${applicationId}`;
  try {
    console.log(`${logPrefix} — start`);
    const existingJob = await Jobs.findById(jobId);
    if (!existingJob) {
      throw new Error(`Job not found for ID: ${jobId}`);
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
    console.log(`${logPrefix} — completed`);
  } catch (error) {
    console.error(`${logPrefix} — error:`, error.message);
    try {
      await Application.findByIdAndUpdate(applicationId, {
        $set: { analysisResume: "failed" },
      });
    } catch (_) {}
  }
}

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
    if (!conversation?.messages?.length) {
      console.error(`[JobProcessor] No conversation for interview: ${interviewId}`);
      return;
    }

    let aiSettings = null;
    if (interview.interviewType === "job_specific" && interview.companyId) {
      const companyId = interview.companyId._id || interview.companyId;
      aiSettings = await AiSettings.findOne({ companyId });
    }

    const job = interview.jobId || {};
    const analysisData = await generateConversationAnalysis({
      candidateName: interview.candidateName,
      jobTitle: job.title || "Interview",
      experienceLevel: job.experienceLevel || null,
      messages: conversation.messages,
      settings: aiSettings?.finalAnalyser || null,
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
      recommendation: analysisData.recommendation,
      analyzedAt: new Date(),
    };
    interview.status = "analyzed";
    await interview.save();

    const candidate = interview.candidateId
      ? await Candidate.findById(interview.candidateId).populate("userId")
      : null;
    const candidateName =
      interview.candidateName || candidate?.userId?.name || "Candidate";
    const email = interview.candidateEmail || candidate?.contactEmail;

    if (interview.interviewType === "general") {
      const score = analysisData.overallScore || 0;
      const passed = score >= GENERAL_PASS_SCORE;

      await Candidate.findByIdAndUpdate(interview.candidateId, {
        $set: {
          "generalInterview.status": passed ? "passed" : "failed",
          "generalInterview.score": score,
          "generalInterview.completedAt": new Date(),
          "generalInterview.retryAvailableAt": passed
            ? null
            : addDays(GENERAL_RETRY_DAYS),
          hasTakenGeneralInterview: true,
        },
        $push: {
          completedInterviews: {
            interviewId: interview._id,
            interviewType: "general",
            score,
            completedAt: new Date(),
          },
        },
      });

      await recalculateAndSaveProfileScore(interview.candidateId);

      if (email) {
        const frontendUrl =
          process.env.FRONTEND_URL || "http://localhost:3000";
        if (passed) {
          await sendGeneralPassEmail({
            to: email,
            candidateName,
            skillInterviewUrl: `${frontendUrl}/dashboard/candidate`,
          }).catch((e) => console.error("[Email] general pass:", e.message));
        } else {
          await sendGeneralFailEmail({ to: email, candidateName }).catch(
            (e) => console.error("[Email] general fail:", e.message),
          );
        }
      }
      return;
    }

    if (interview.interviewType === "skill_based") {
      const techScore =
        analysisData.technicalScore ?? analysisData.overallScore ?? 0;
      const passed = techScore >= SKILL_PASS_TECH_SCORE;
      const skillsCovered = interview.metadata?.skillsCovered || [];

      await Candidate.findByIdAndUpdate(interview.candidateId, {
        $push: {
          skillInterviews: {
            interviewId: interview._id,
            skillsCovered,
            status: passed ? "passed" : "failed",
            overallScore: techScore,
            completedAt: new Date(),
            retryAvailableAt: passed ? null : addDays(SKILL_RETRY_DAYS),
          },
          completedInterviews: {
            interviewId: interview._id,
            interviewType: "skill_based",
            score: techScore,
            completedAt: new Date(),
          },
        },
      });

      if (passed) {
        await markTalentPoolReady(interview.candidateId);
        await recalculateAndSaveProfileScore(interview.candidateId);
        if (email) {
          await sendSkillPassEmail({ to: email, candidateName }).catch(
            (e) => console.error("[Email] skill pass:", e.message),
          );
        }
      } else if (email) {
        await sendSkillFailEmail({ to: email, candidateName }).catch((e) =>
          console.error("[Email] skill fail:", e.message),
        );
      }
      return;
    }

    if (interview.interviewType === "job_specific" && interview.applicationId) {
      await Application.findByIdAndUpdate(interview.applicationId, {
        $set: {
          status: "ai_interview_complete",
          "aiFinalInterviewAnalysis.matchScore":
            analysisData.matchScore || analysisData.overallScore,
          "aiFinalInterviewAnalysis.summary": analysisData.summary,
          "aiFinalInterviewAnalysis.strengths": analysisData.strengths || [],
          "aiFinalInterviewAnalysis.weaknesses": analysisData.weaknesses || [],
          "aiFinalInterviewAnalysis.analyzedAt": new Date(),
          "aiFinalInterviewAnalysis.recommendation":
            analysisData.recommendation,
        },
      });

      // Strict: both interview score and resume match must clear 70
      await handleJobInterviewDecision({
        applicationId: interview.applicationId,
        interviewId: interview._id,
        overallScore: analysisData.overallScore || 0,
        summary: analysisData.summary,
      });
    }
  } catch (error) {
    console.error("[JobProcessor] Final analysis error:", error);
  }
}
