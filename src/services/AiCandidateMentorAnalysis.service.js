// Generates candidate-facing mentor coaching reports from interview transcripts.

import { geminiGenerateJson } from "./vertexGemini.service.js";
import { normalizeMentorReportData } from "../utils/mentorReportNormalize.utils.js";
import { VERTEX_ANALYSIS_MODEL } from "../config/vertexModels.config.js";
import { MENTOR_UNLOCK_PRICES_INR } from "../helpers/mentorAnalysis.constants.js";

const INTERVIEW_TYPE_LABELS = {
  general: "General Skills Interview",
  skill_based: "Skill Assessment Interview",
  job_specific: "Job Interview",
  coding: "Coding Interview",
  verbal: "Verbal Interview",
};

const messageText = (m) => {
  const text = m.content ?? m.text;
  if (!String(text ?? "").trim()) {
    throw new Error("Transcript message missing text content");
  }
  return String(text);
};

const buildTranscript = (messages) =>
  messages
    .map((m) => {
      const label = m.role === "ai" ? "Interviewer" : "Candidate";
      return `${label}: ${messageText(m)}`;
    })
    .join("\n\n");

const buildStageSections = (stageSessions = []) =>
  stageSessions
    .map((stage, i) => {
      const label = stage.stageLabel || stage.stageType || `Round ${i + 1}`;
      const transcript = buildTranscript(stage.messages || []);
      const analysis = stage.aiAnalysis
        ? `Recruiter scores — overall: ${stage.aiAnalysis.overallScore ?? "n/a"}, communication: ${stage.aiAnalysis.communicationScore ?? "n/a"}, technical: ${stage.aiAnalysis.technicalScore ?? "n/a"}. Summary: ${stage.aiAnalysis.summary || ""}`
        : "";
      return `### ${label} (${stage.stageType || "round"})
${analysis}
${stage.codeTasksSummary ? `Code exercises:\n${stage.codeTasksSummary}\n` : ""}
Transcript:
${transcript || "(empty)"}`;
    })
    .join("\n\n");

export const isMentorReportIncomplete = (report) => {
  if (!report || typeof report !== "object") return true;
  const checks = [
    Boolean(String(report.executiveSummary || "").trim()),
    Array.isArray(report.whatWentWell) && report.whatWentWell.length >= 1,
    Array.isArray(report.areasToImprove) && report.areasToImprove.length >= 2,
    Array.isArray(report.stageFeedback) && report.stageFeedback.length >= 1,
    Array.isArray(report.actionPlan) && report.actionPlan.length >= 2,
    Array.isArray(report.learningResources) &&
      report.learningResources.length >= 2,
    Array.isArray(report.interviewTips) && report.interviewTips.length >= 2,
    report.overallScore != null && Number(report.overallScore) > 0,
  ];
  return checks.some((ok) => !ok);
};

const MENTOR_JSON_SHAPE = `{
  "executiveSummary": "1-2 crisp sentences on overall performance and next focus",
  "highlights": ["short bullet 1", "short bullet 2", "short bullet 3"],
  "overallScore": 65,
  "scoreBreakdown": {
    "communication": 70,
    "technical": 60,
    "confidence": 65,
    "structure": 62
  },
  "stageFeedback": [
    {
      "stageLabel": "Verbal Round",
      "stageType": "verbal_round",
      "summary": "One sentence on this round",
      "strengths": ["short strength"],
      "improvements": ["short improvement"]
    }
  ],
  "whatWentWell": [
    { "title": "string", "detail": "one short sentence" }
  ],
  "areasToImprove": [
    { "title": "string", "detail": "one short sentence" }
  ],
  "actionPlan": [
    { "priority": "high", "task": "string", "timeframe": "This week" }
  ],
  "learningResources": [
    { "title": "string", "url": "https://...", "type": "article", "whyRecommended": "short reason", "isFree": true }
  ],
  "practicePrompts": ["prompt 1", "prompt 2"],
  "interviewTips": ["tip 1", "tip 2", "tip 3"]
}`;

export const generateCandidateMentorAnalysis = async ({
  candidateName,
  interviewType,
  jobTitle,
  skills = [],
  messages,
  stageSessions = [],
  interviewOverallAnalysis = null,
  hideOutcome = false,
  jobDescription = "",
  experienceLevel = "",
  codeTasksSummary = "",
  settings = null,
}) => {
  const transcript = buildTranscript(messages);
  const stageSections = buildStageSections(stageSessions);
  const typeLabel = INTERVIEW_TYPE_LABELS[interviewType] || "Interview";
  const skillsHint =
    skills.length > 0 ? `Skills assessed: ${skills.join(", ")}.` : "";
  const firstName =
    String(candidateName || "Candidate")
      .trim()
      .split(/\s+/)[0] || "Candidate";
  const customPrompt = settings?.customPrompt
    ? String(settings.customPrompt).trim()
    : "";

  const formatEvidenceList = (items) => {
    if (!Array.isArray(items) || !items.length) return "";
    return items
      .map((item) => {
        if (typeof item === "string") return `- ${item}`;
        const point = item?.point || "";
        const evidence = item?.evidence || "";
        if (!point) return null;
        return evidence
          ? `- ${point} (evidence: ${evidence})`
          : `- ${point}`;
      })
      .filter(Boolean)
      .join("\n");
  };

  const strengthsGrounding = formatEvidenceList(
    interviewOverallAnalysis?.strengths,
  );
  const weaknessesGrounding = formatEvidenceList(
    interviewOverallAnalysis?.weaknesses,
  );

  const scoreHint = interviewOverallAnalysis
    ? `Reference recruiter overall analysis scores — overall: ${interviewOverallAnalysis.overallScore ?? "n/a"}, communication: ${interviewOverallAnalysis.communicationScore ?? "n/a"}, technical: ${interviewOverallAnalysis.technicalScore ?? "n/a"}. Align mentor scores with actual performance; never default to 0.
Ground whatWentWell in these recruiter strengths (use their evidence as exampleFromInterview):
${strengthsGrounding || "(none)"}
Ground areasToImprove in these recruiter weaknesses (use their evidence as exampleFromInterview):
${weaknessesGrounding || "(none)"}`
    : "Score based on transcript quality. Never default scores to 0 unless the candidate truly answered nothing.";

  const prompt = `You are an elite interview coach. Write a SHORT, crisp mentor report — not a hiring decision.

Candidate: ${candidateName} (${firstName})
Interview type: ${typeLabel}
Role: ${jobTitle || typeLabel}
${experienceLevel ? `Seniority: ${experienceLevel}` : ""}
${skillsHint}
${jobDescription ? `Job context:\n${jobDescription.slice(0, 1200)}` : ""}
${customPrompt ? `Company notes:\n${customPrompt}` : ""}

${scoreHint}

ROUND-BY-ROUND INPUT:
${stageSections || transcript || "(empty)"}

${codeTasksSummary && !stageSections ? `\nCODE REVIEW:\n${codeTasksSummary}` : ""}

Rules:
- Be concise. No long paragraphs. No mentor letter.
- executiveSummary: max 2 sentences
- highlights: exactly 3 short bullets
- stageFeedback: one entry per round listed above
- whatWentWell: 2 items max, short — reference specific transcript moments from the recruiter strengths evidence above
- areasToImprove: 2-3 items max, short — reference specific transcript moments from the recruiter weaknesses evidence above
- actionPlan: 2-3 tasks
- learningResources: 3-4 real free https URLs for their gaps
- practicePrompts: 2-3 prompts
- interviewTips: 3 short tips
- overallScore and scoreBreakdown must reflect actual performance (typical range 35-85 for mixed interviews)

${hideOutcome ? "Do NOT mention pass/fail or hiring outcome." : "Focus on coaching, not rejection."}

Return ONLY valid JSON:
${MENTOR_JSON_SHAPE}`;

  const raw = await geminiGenerateJson({
    userPrompt: prompt,
    systemInstruction:
      "Return ONLY valid JSON. Keep every field short. No mentor letter. No question-by-question section. Scores must match transcript quality.",
    model: VERTEX_ANALYSIS_MODEL,
    temperature: 0.35,
    maxOutputTokens: 4096,
  });

  let report = normalizeMentorReportData(raw);

  if (isMentorReportIncomplete(report)) {
    console.warn(
      "[MentorAnalysis] Incomplete report after first pass — requesting missing sections",
    );
    const missingPrompt = `Complete this mentor report for ${firstName}. Keep it SHORT.

ROUNDS:
${stageSections || transcript}

PARTIAL JSON:
${JSON.stringify(report)}

Fill missing fields. Match stageFeedback to each round. Real https URLs only.
Return complete JSON:
${MENTOR_JSON_SHAPE}`;

    const fillRaw = await geminiGenerateJson({
      userPrompt: missingPrompt,
      systemInstruction:
        "Return ONLY valid complete JSON. Short strings only. No mentor letter.",
      model: VERTEX_ANALYSIS_MODEL,
      temperature: 0.3,
      maxOutputTokens: 4096,
    });

    report = mergeMentorReports(report, normalizeMentorReportData(fillRaw));
  }

  if (isMentorReportIncomplete(report)) {
    report = ensureMinimumMentorContent(report, {
      firstName,
      jobTitle: jobTitle || typeLabel,
      skills,
      messages,
      stageSessions,
      interviewOverallAnalysis,
    });
  }

  return applyInterviewScoreFallback(report, interviewOverallAnalysis);
};

function applyInterviewScoreFallback(report, interviewAnalysis) {
  if (!interviewAnalysis) return report;
  const next = { ...report };
  if (next.overallScore == null || next.overallScore <= 0) {
    next.overallScore = interviewAnalysis.overallScore ?? next.overallScore;
  }
  next.scoreBreakdown = {
    communication:
      next.scoreBreakdown?.communication ||
      interviewAnalysis.communicationScore ||
      null,
    technical:
      next.scoreBreakdown?.technical ||
      interviewAnalysis.technicalScore ||
      null,
    confidence: next.scoreBreakdown?.confidence || null,
    structure: next.scoreBreakdown?.structure || null,
  };
  if (next.scoreBreakdown.confidence == null && next.scoreBreakdown.communication) {
    next.scoreBreakdown.confidence = next.scoreBreakdown.communication;
  }
  if (next.scoreBreakdown.structure == null && next.scoreBreakdown.communication) {
    next.scoreBreakdown.structure = Math.max(
      0,
      (next.scoreBreakdown.communication + (next.scoreBreakdown.technical || 0)) / 2,
    );
  }
  return normalizeMentorReportData(next);
}

function mergeMentorReports(primary, secondary) {
  const pickArray = (a, b, min = 1) =>
    Array.isArray(a) && a.length >= min
      ? a
      : Array.isArray(b) && b.length
        ? b
        : a || [];

  return normalizeMentorReportData({
    executiveSummary:
      primary.executiveSummary || secondary.executiveSummary || "",
    highlights: pickArray(primary.highlights, secondary.highlights, 3),
    overallScore: primary.overallScore ?? secondary.overallScore,
    scoreBreakdown: {
      communication:
        primary.scoreBreakdown?.communication ??
        secondary.scoreBreakdown?.communication,
      technical:
        primary.scoreBreakdown?.technical ??
        secondary.scoreBreakdown?.technical,
      confidence:
        primary.scoreBreakdown?.confidence ??
        secondary.scoreBreakdown?.confidence,
      structure:
        primary.scoreBreakdown?.structure ??
        secondary.scoreBreakdown?.structure,
    },
    stageFeedback: pickArray(primary.stageFeedback, secondary.stageFeedback, 1),
    whatWentWell: pickArray(primary.whatWentWell, secondary.whatWentWell, 1),
    areasToImprove: pickArray(
      primary.areasToImprove,
      secondary.areasToImprove,
      2,
    ),
    actionPlan: pickArray(primary.actionPlan, secondary.actionPlan, 2),
    learningResources: pickArray(
      primary.learningResources,
      secondary.learningResources,
      2,
    ),
    practicePrompts: pickArray(
      primary.practicePrompts,
      secondary.practicePrompts,
      2,
    ),
    interviewTips: pickArray(
      primary.interviewTips,
      secondary.interviewTips,
      2,
    ),
  });
}

function ensureMinimumMentorContent(
  report,
  { firstName, jobTitle, skills, messages, stageSessions, interviewOverallAnalysis },
) {
  const skillList =
    Array.isArray(skills) && skills.length
      ? skills.slice(0, 5).map((s) => String(s))
      : ["HTML", "CSS", "JavaScript", "React"];

  const aiQuestions = (messages || [])
    .filter((m) => m.role === "ai" && (m.content ?? m.text))
    .map((m) => String(m.content ?? m.text).trim())
    .filter(Boolean);

  const toEvidence = (item) => {
    if (typeof item === "string") return { point: item, evidence: "" };
    return {
      point: String(item?.point || "").trim(),
      evidence: String(item?.evidence || "").trim(),
    };
  };

  const analysisStrengths = Array.isArray(interviewOverallAnalysis?.strengths)
    ? interviewOverallAnalysis.strengths.map(toEvidence).filter((s) => s.point)
    : [];
  const analysisWeaknesses = Array.isArray(interviewOverallAnalysis?.weaknesses)
    ? interviewOverallAnalysis.weaknesses.map(toEvidence).filter((w) => w.point)
    : [];

  const next = { ...report };

  if (!next.executiveSummary) {
    next.executiveSummary = `${firstName}, here's focused feedback from your ${jobTitle} interview and a short plan to improve.`;
  }
  if (!next.highlights?.length) {
    next.highlights = [
      "Round-by-round feedback below",
      "Top skills to practice this week",
      "Free resources matched to your gaps",
    ];
  }
  if (!next.stageFeedback?.length && stageSessions?.length) {
    next.stageFeedback = stageSessions.map((stage, i) => ({
      stageLabel: stage.stageLabel || `Round ${i + 1}`,
      stageType: stage.stageType || "round",
      summary: `Feedback for ${stage.stageLabel || `round ${i + 1}`}.`,
      strengths: ["Stayed engaged in this round"],
      improvements: [`Practice core ${skillList[0]} concepts with short examples`],
    }));
  }
  if (!next.whatWentWell?.length) {
    next.whatWentWell = analysisStrengths.length
      ? analysisStrengths.slice(0, 2).map((s) => ({
          title: s.point,
          detail: s.evidence || "This stood out positively in your interview.",
          exampleFromInterview: s.evidence || undefined,
        }))
      : [
          {
            title: "Completed the interview",
            detail:
              "Showing up and answering gives a clear baseline to improve from.",
          },
        ];
  }
  if (!next.areasToImprove?.length) {
    next.areasToImprove = analysisWeaknesses.length
      ? analysisWeaknesses.slice(0, 3).map((w) => ({
          title: w.point,
          detail: w.evidence
            ? `In the interview: ${w.evidence}`
            : `Focus on clarifying ${w.point} with a concrete example.`,
          exampleFromInterview: w.evidence || undefined,
          impact: "Improving this will raise your next interview score.",
        }))
      : skillList.slice(0, 2).map((skill) => ({
          title: `Strengthen ${skill}`,
          detail: `Explain ${skill} with a definition and one tiny example.`,
        }));
  }
  if (!next.actionPlan?.length) {
    const firstGap = analysisWeaknesses[0];
    next.actionPlan = [
      {
        priority: "high",
        task: firstGap?.evidence
          ? `Rehearse a clearer answer for: ${firstGap.point} — revisit the moment when ${firstGap.evidence}`
          : firstGap?.point
            ? `Practice explaining: ${firstGap.point}`
            : `Build a short practice answer for ${skillList[0]} and say it aloud`,
        timeframe: "This week",
      },
      {
        priority: "medium",
        task: "Record yourself answering 3 common interview questions",
        timeframe: "Next 7 days",
      },
    ];
  }
  if (!next.learningResources?.length) {
    next.learningResources = [
      {
        title: "MDN Web Docs",
        url: "https://developer.mozilla.org/en-US/docs/Learn_web_development",
        type: "docs",
        whyRecommended: "Free fundamentals for web interviews.",
        isFree: true,
      },
      {
        title: "React docs — Learn",
        url: "https://react.dev/learn",
        type: "docs",
        whyRecommended: "Official React learning path.",
        isFree: true,
      },
    ];
  }
  if (!next.practicePrompts?.length) {
    next.practicePrompts = aiQuestions.slice(0, 2).length
      ? aiQuestions.slice(0, 2)
      : ["Explain HTML, CSS, and JavaScript roles in a simple UI."];
  }
  if (!next.interviewTips?.length) {
    next.interviewTips = [
      "Use definition → example → when you'd use it.",
      "If unsure, say how you'd find the answer.",
      "Keep answers under 90 seconds.",
    ];
  }

  return applyInterviewScoreFallback(
    normalizeMentorReportData(next),
    interviewOverallAnalysis,
  );
}

export const getMentorAnalysisPolicy = ({
  interviewType,
  passed,
}) => {
  const normalized =
    interviewType === "skill_based"
      ? "skill_based"
      : interviewType === "general"
        ? "general"
        : "job_specific";

  return {
    shouldGenerate: true,
    unlockPriceInr: MENTOR_UNLOCK_PRICES_INR[normalized] ?? 0,
    requiresPayment: false,
    hideOutcome: normalized === "job_specific" ? !passed : false,
    isUnlocked: true,
  };
};
