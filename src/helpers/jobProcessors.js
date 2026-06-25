import Jobs from "../models/Jobs.js";
import { resolveFileBuffer } from "../utils/fileStorage.utils.js";
import { withTimeout } from "../utils/asyncTimeout.utils.js";
import Application from "../models/Application.js";
import Interview from "../models/Interview.js";
import AiSettings from "../models/AiSettings.js";
import InterviewConversation from "../models/InterviewConversation.js";
import { aiResumeAnalysis } from "../services/AiResumeAnalyser.js";
import {
  generateConversationAnalysis,
  scoreCandidateAnswer,
} from "../services/AiInterviewConversation.js";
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
import {
  generateCandidateMentorAnalysis,
  getMentorAnalysisPolicy,
} from "../services/AiCandidateMentorAnalysis.service.js";
import { sendAnalysisReadyEmail } from "../services/mail.service.js";
import {
  GENERAL_PASS_SCORE,
  SKILL_PASS_TECH_SCORE,
  JOB_PASS_SCORE,
  JOB_PASS_RESUME_MATCH,
} from "./mentorAnalysis.constants.js";

/** Derive pass/fail from stored aiAnalysis (after final analysis has run). */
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

  if (interview.interviewType === "job_specific") {
    let resumeMatch = 0;
    if (interview.applicationId) {
      const application = await Application.findById(interview.applicationId);
      resumeMatch = application?.aiResumeToJobAnalysis?.jobMatchScore ?? 0;
    }
    const passed =
      overallScore >= JOB_PASS_SCORE && resumeMatch >= JOB_PASS_RESUME_MATCH;
    return { passed, overallScore };
  }

  return { passed: false, overallScore };
}

/**
 * Ensure mentor analysis exists or is being generated for an analyzed interview.
 * Returns true if generation was kicked off.
 */
export async function ensureCandidateMentorAnalysis(interview) {
  const mentorStatus = interview.candidateMentorAnalysis?.status;

  if (mentorStatus === "pending" || mentorStatus === "processing") {
    return false;
  }

  if (mentorStatus === "ready" || mentorStatus === "skipped") {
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

  if (interview.status !== "analyzed") {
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

  processCandidateMentorAnalysis({
    interviewId: interview._id.toString(),
    passed: outcome.passed,
    overallScore: outcome.overallScore,
  }).catch((err) =>
    console.error(
      `[MentorAnalysis] Backfill mentor ${interview._id}:`,
      err.message,
    ),
  );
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
      console.error(
        `[JobProcessor] No conversation for interview: ${interviewId}`,
      );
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
        const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
        if (passed) {
          await sendGeneralPassEmail({
            to: email,
            candidateName,
            skillInterviewUrl: `${frontendUrl}/dashboard/candidate`,
          }).catch((e) => console.error("[Email] general pass:", e.message));
        } else {
          await sendGeneralFailEmail({ to: email, candidateName }).catch((e) =>
            console.error("[Email] general fail:", e.message),
          );
        }
      }

      await enqueueCandidateMentorAnalysis({
        interviewId: interview._id.toString(),
        interviewType: "general",
        passed,
        overallScore: score,
      });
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
          await sendSkillPassEmail({ to: email, candidateName }).catch((e) =>
            console.error("[Email] skill pass:", e.message),
          );
        }
      } else if (email) {
        await sendSkillFailEmail({ to: email, candidateName }).catch((e) =>
          console.error("[Email] skill fail:", e.message),
        );
      }

      await enqueueCandidateMentorAnalysis({
        interviewId: interview._id.toString(),
        interviewType: "skill_based",
        passed,
        overallScore: techScore,
      });
      return;
    }

    if (interview.interviewType === "job_specific") {
      const application = interview.applicationId
        ? await Application.findById(interview.applicationId)
        : null;
      const resumeMatch =
        application?.aiResumeToJobAnalysis?.jobMatchScore ?? 0;
      const passed =
        (analysisData.overallScore || 0) >= JOB_PASS_SCORE &&
        resumeMatch >= JOB_PASS_RESUME_MATCH;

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
            "aiFinalInterviewAnalysis.analyzedAt": new Date(),
            "aiFinalInterviewAnalysis.recommendation":
              analysisData.recommendation,
          },
        });

        await handleJobInterviewDecision({
          applicationId: interview.applicationId,
          interviewId: interview._id,
          overallScore: analysisData.overallScore || 0,
          summary: analysisData.summary,
        });
      }

      await enqueueCandidateMentorAnalysis({
        interviewId: interview._id.toString(),
        interviewType: "job_specific",
        passed,
        overallScore: analysisData.overallScore || 0,
      });
      return;
    }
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

  try {
    processCandidateMentorAnalysis({ interviewId, passed, overallScore }).catch(
      (err) =>
        console.error(
          "[JobProcessor] Mentor analysis inline error:",
          err.message,
        ),
    );
  } catch (qErr) {
    console.error(
      "[JobProcessor] Mentor analysis enqueue failed:",
      qErr.message,
    );
  }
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
      .populate("jobId", "title skills")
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

    const conversation = await InterviewConversation.findOne({ interviewId });
    if (!conversation?.messages?.length) {
      throw new Error("No conversation messages for mentor analysis");
    }

    const job = interview.jobId || {};
    const skills =
      interview.metadata?.skillsCovered ||
      (Array.isArray(job.skills) ? job.skills : []);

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
      messages: conversation.messages,
      hideOutcome: policy.hideOutcome,
    });

    const jobTitle =
      interview.interviewType === "job_specific"
        ? job.title || "Job Interview"
        : interview.interviewType === "skill_based"
          ? "Skill Assessment Interview"
          : "General Skills Interview";

    await Interview.findByIdAndUpdate(interviewId, {
      $set: {
        "candidateMentorAnalysis.status": "ready",
        "candidateMentorAnalysis.generatedAt": new Date(),
        "candidateMentorAnalysis.preview": {
          executiveSummary: reportData.executiveSummary || "",
          highlights: reportData.highlights || [],
        },
        "candidateMentorAnalysis.report": {
          mentorLetter: reportData.mentorLetter || "",
          overallScore: reportData.overallScore ?? null,
          scoreBreakdown: reportData.scoreBreakdown || {},
          whatWentWell: reportData.whatWentWell || [],
          areasToImprove: reportData.areasToImprove || [],
          questionByQuestion: reportData.questionByQuestion || [],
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
      await sendAnalysisReadyEmail({
        to: email,
        userName: interview.candidateName,
        jobTitle,
        dashboardUrl: `${frontendUrl}/candidate/interviews/${interviewId}?tab=analysis`,
        userType: "candidate",
      }).catch((e) =>
        console.error(`${logPrefix} — analysis email failed:`, e.message),
      );
    }

    console.log(`${logPrefix} — completed`);
  } catch (error) {
    console.error(`${logPrefix} — error:`, error.message);
    await Interview.findByIdAndUpdate(interviewId, {
      $set: { "candidateMentorAnalysis.status": "failed" },
    }).catch(() => {});
  }
}

export async function processScoringAnalysis({ interviewId }) {
  if (!interviewId) {
    console.error("[AnswerScoring] No interviewId provided");
    return false;
  }

  try {
    console.log(`[AnswerScoring] Starting for interview: ${interviewId}`);

    // Load both documents
    const [conversation, interview] = await Promise.all([
      InterviewConversation.findOne({ interviewId }),
      Interview.findById(interviewId),
    ]);

    if (!conversation || !conversation.messages?.length) {
      console.log(
        `[AnswerScoring] No conversation found or no messages for ${interviewId}`,
      );
      return false;
    }

    const messages = conversation.messages;
    let scoredCount = 0;

    // Process messages in order
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];

      // Look for candidate answer followed by AI message (where we store evaluation)
      if (
        msg.role === "candidate" &&
        i + 1 < messages.length &&
        messages[i + 1].role === "ai"
      ) {
        const candidateAnswer = msg.content?.trim();
        const aiMessage = messages[i + 1]; // This is where we attach evaluation

        // Find the last AI question before this answer
        let lastQuestion = "";
        for (let j = i - 1; j >= 0; j--) {
          if (messages[j].role === "ai" && messages[j].type === "question") {
            lastQuestion = messages[j].content;
            break;
          }
        }

        if (!candidateAnswer || !lastQuestion) {
          continue;
        }

        // Score it (reuses your existing logic)
        const evaluation = await scoreCandidateAnswer({
          lastQuestion,
          candidateAnswer,
          interviewType: interview?.interviewType || "job_specific",
        });

        // Attach evaluation to the AI message that follows the answer
        aiMessage.evaluation = evaluation;
        scoredCount++;

        console.log(
          `[AnswerScoring] Scored Q&A #${scoredCount} | Overall: ${evaluation.overall}`,
        );
      }
    }

    // Save back to DB
    await conversation.save();

    // Optional: Mark on main Interview document
    await Interview.updateOne(
      { _id: interviewId },
      {
        $set: {
          "metadata.answersScored": true,
          "metadata.scoredAt": new Date(),
        },
      },
    );

    console.log(
      `[AnswerScoring] ✅ Completed. Scored ${scoredCount} answers for interview ${interviewId}`,
    );

    return true;
  } catch (error) {
    console.error("[AnswerScoring] ❌ Failed:", error.message);
    if (error.stack) console.error(error.stack);
    return false;
  }
}
