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
import { emailQueue } from "./queues.js";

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
    let aiData;
    try {
      aiData = await withTimeout(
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
    } catch (aiError) {
      console.warn(
        `${logPrefix} — AI timeout/error, heuristic fallback:`,
        aiError.message,
      );
      const { heuristicResumeAnalysis } = await import(
        "../utils/heuristicResumeAnalysis.utils.js"
      );
      aiData = heuristicResumeAnalysis({
        resumeText: extractedText,
        jobTitle: existingJob.title,
        jobDescription: existingJob.description,
        jobExperienceLevel: existingJob.experienceLevel,
        jobSkills: existingJob.skills,
      });
    }

    const analysis = aiData.aiResumeToJobAnalysis || {};
    const method = aiData.analysisMethod || "ai";

    const existingApp = await Application.findById(applicationId).select(
      "extractedSkills",
    );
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
    console.log(
      `${logPrefix} — completed (${method}) scores: match=${analysis.jobMatchScore} ai=${analysis.aiScore}`,
    );
  } catch (error) {
    console.error(`${logPrefix} — error:`, error.message);
    // Last-resort: never leave recruiters without scores if we had resume text
    try {
      const app = await Application.findById(applicationId).populate("jobId");
      if (app?.jobId) {
        const { heuristicResumeAnalysis } = await import(
          "../utils/heuristicResumeAnalysis.utils.js"
        );
        let extractedText = "";
        if (resume) {
          try {
            const fileBuffer = await resolveFileBuffer(resume);
            const { default: pdfParse } =
              await import("pdf-parse/lib/pdf-parse.js");
            const pdfData = await pdfParse(fileBuffer);
            extractedText = pdfData.text || "";
          } catch {
            /* PDF already failed earlier */
          }
        }
        if (extractedText.trim()) {
          const fallback = heuristicResumeAnalysis({
            resumeText: extractedText,
            jobTitle: app.jobId.title,
            jobDescription: app.jobId.description,
            jobExperienceLevel: app.jobId.experienceLevel,
            jobSkills: app.jobId.skills,
          });
          const scores = fallback.aiResumeToJobAnalysis || {};
          await Application.findByIdAndUpdate(applicationId, {
            $set: {
              analysisResume: "completed",
              extractedSkills: fallback.extractedSkills,
              extractedExperience: fallback.extractedExperience,
              experienceLevel: fallback.experienceLevel,
              "aiResumeToJobAnalysis.aiScore": scores.aiScore ?? 40,
              "aiResumeToJobAnalysis.jobRelevanceScore":
                scores.jobRelevanceScore ?? 40,
              "aiResumeToJobAnalysis.jobMatchScore": scores.jobMatchScore ?? 40,
            },
          });
          console.log(`${logPrefix} — recovered via emergency heuristic`);
          return;
        }
      }
      await Application.findByIdAndUpdate(applicationId, {
        $set: { analysisResume: "failed" },
      });
    } catch (_) {
      await Application.findByIdAndUpdate(applicationId, {
        $set: { analysisResume: "failed" },
      });
    }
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

    // LEGACY general/skill interviews: analysis stays on the Interview
    // document (historical record) but no candidate status/score updates —
    // these flows were removed in Phase 1.
    if (interview.interviewType === "general") {
      const score = analysisData.overallScore || 0;
      await enqueueCandidateMentorAnalysis({
        interviewId: interview._id.toString(),
        interviewType: "general",
        passed: score >= GENERAL_PASS_SCORE,
        overallScore: score,
      });
      return;
    }

    if (interview.interviewType === "skill_based") {
      const techScore =
        analysisData.technicalScore ?? analysisData.overallScore ?? 0;
      await enqueueCandidateMentorAnalysis({
        interviewId: interview._id.toString(),
        interviewType: "skill_based",
        passed: techScore >= SKILL_PASS_TECH_SCORE,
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
