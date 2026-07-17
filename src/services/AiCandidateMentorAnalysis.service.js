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

const buildTranscript = (messages) =>
  messages
    .map((m) => {
      const label = m.role === "ai" ? "Interviewer" : "Candidate";
      return `${label}: ${m.content}`;
    })
    .join("\n\n");

/** True when a saved/generated report is missing required coaching sections. */
export const isMentorReportIncomplete = (report) => {
  if (!report || typeof report !== "object") return true;
  const checks = [
    Array.isArray(report.whatWentWell) && report.whatWentWell.length >= 1,
    Array.isArray(report.areasToImprove) && report.areasToImprove.length >= 2,
    Array.isArray(report.questionByQuestion) &&
      report.questionByQuestion.length >= 1,
    Array.isArray(report.actionPlan) && report.actionPlan.length >= 3,
    Array.isArray(report.learningResources) &&
      report.learningResources.length >= 3,
    Array.isArray(report.practicePrompts) && report.practicePrompts.length >= 3,
    Array.isArray(report.interviewTips) && report.interviewTips.length >= 3,
    Boolean(String(report.mentorLetter || "").trim()),
  ];
  return checks.some((ok) => !ok);
};

const MENTOR_JSON_SHAPE = `{
  "executiveSummary": "2-3 sentence overview of the interview performance and growth path",
  "highlights": ["bullet1", "bullet2", "bullet3"],
  "mentorLetter": "Warm personal letter, max 3 short paragraphs, address candidate by first name",
  "overallScore": 0,
  "scoreBreakdown": {
    "communication": 0,
    "technical": 0,
    "confidence": 0,
    "structure": 0
  },
  "whatWentWell": [
    { "title": "string", "detail": "string", "exampleFromInterview": "string" }
  ],
  "areasToImprove": [
    { "title": "string", "detail": "string", "exampleFromInterview": "string", "impact": "string" }
  ],
  "questionByQuestion": [
    { "question": "string", "yourAnswer": "brief summary of what they said", "feedback": "coaching feedback — no numeric score" }
  ],
  "actionPlan": [
    { "priority": "high", "task": "string", "timeframe": "This week" }
  ],
  "learningResources": [
    { "title": "string", "url": "https://...", "type": "article", "whyRecommended": "string", "isFree": true }
  ],
  "practicePrompts": ["practice question 1", "practice question 2", "practice question 3"],
  "interviewTips": ["tip 1", "tip 2", "tip 3", "tip 4", "tip 5"]
}`;

/**
 * Generate a candidate-facing mentor report (teacher tone, not HR hiring lens).
 * What: whole-transcript coaching. Why: no per-turn /10 marks — actionable growth + real resources.
 */
export const generateCandidateMentorAnalysis = async ({
  candidateName,
  interviewType,
  jobTitle,
  skills = [],
  messages,
  hideOutcome = false,
  jobDescription = "",
  experienceLevel = "",
  codeTasksSummary = "",
  settings = null,
}) => {
  const transcript = buildTranscript(messages);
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

  const prompt = `You are an elite career mentor and interview coach. Your job is to turn THIS interview into the best personalized coaching report the candidate has ever received — NOT a hiring decision.

Candidate: ${candidateName}
First name: ${firstName}
Interview type: ${typeLabel}
Role context: ${jobTitle || typeLabel}
${experienceLevel ? `Target seniority: ${experienceLevel}` : ""}
${skillsHint}
${jobDescription ? `JOB DESCRIPTION (coach toward this role):\n${jobDescription}` : ""}
${customPrompt ? `COMPANY MENTOR / ANALYSER NOTES:\n${customPrompt}` : ""}

FULL INTERVIEW TRANSCRIPT (analyse the conversation as a whole — do NOT invent per-turn numeric scores):
${transcript || "(empty)"}
${codeTasksSummary ? `\nCODE REVIEW EXERCISES:\n${codeTasksSummary}` : ""}

Write a complete personalized mentor analysis. Quote or paraphrase what the candidate actually said.
Even if the interview was short or the candidate struggled, still fill EVERY section with useful coaching.

${hideOutcome ? "Do NOT mention pass/fail, hiring decision, or whether they got the job. Frame this as personalized feedback to help them grow." : "You may reference their performance level but focus on coaching, not rejection."}

HARD REQUIREMENTS (do not leave any array empty):
- executiveSummary: 2-3 sentences summarizing how the interview went and the growth path
- highlights: exactly 3 short bullets
- mentorLetter: max 3 short paragraphs (keep concise so other fields fit)
- whatWentWell: at least 2 items (find something positive — effort, honesty, communication attempts, curiosity)
- areasToImprove: at least 3 items with concrete examples from the transcript
- questionByQuestion: one entry for EACH interviewer question — feedback only, NO numeric score fields
- actionPlan: at least 4 prioritized tasks with timeframes
- learningResources: at least 5 REAL free https URLs matched to THEIR gaps (MDN, freeCodeCamp, YouTube, official docs, React docs, etc.) — never fake URLs
- practicePrompts: at least 4 practice questions tailored to this job/transcript
- interviewTips: at least 5 tips tied to THIS interview

CRITICAL JSON RULES:
- Return ONE JSON object only (no markdown fences).
- Use double quotes for all keys and string values.
- Escape newlines inside strings as \\n.
- Arrays MUST be real JSON arrays of objects/strings — never empty, never stringified.
- Do NOT include a "score" field on questionByQuestion items.

Return ONLY valid JSON matching this shape:
${MENTOR_JSON_SHAPE}`;

  const raw = await geminiGenerateJson({
    userPrompt: prompt,
    systemInstruction:
      "Return ONLY valid complete JSON. Never return empty arrays for whatWentWell, areasToImprove, questionByQuestion, actionPlan, learningResources, practicePrompts, or interviewTips. Prefer free https learning URLs. No per-question numeric scores.",
    model: VERTEX_ANALYSIS_MODEL,
    temperature: 0.4,
    maxOutputTokens: 8192,
  });

  let report = normalizeMentorReportData(raw);

  if (isMentorReportIncomplete(report)) {
    console.warn(
      "[MentorAnalysis] Incomplete report after first pass — requesting missing sections",
    );
    const missingPrompt = `You previously wrote a partial mentor report for ${firstName} (${typeLabel}: ${jobTitle || typeLabel}).

TRANSCRIPT:
${transcript}

PARTIAL REPORT SO FAR (JSON):
${JSON.stringify(report)}

Fill EVERY missing/empty section. Keep mentorLetter if already good; complete all arrays.
HARD REQUIREMENTS:
- whatWentWell >= 2
- areasToImprove >= 3
- questionByQuestion covers each interviewer question (>= 1) with feedback only (no score)
- actionPlan >= 4
- learningResources >= 5 with real https URLs
- practicePrompts >= 4
- interviewTips >= 5
- highlights >= 3
- executiveSummary present

Return ONE complete JSON object matching:
${MENTOR_JSON_SHAPE}`;

    const fillRaw = await geminiGenerateJson({
      userPrompt: missingPrompt,
      systemInstruction:
        "Return ONLY valid complete JSON. No empty required arrays. No per-question scores.",
      model: VERTEX_ANALYSIS_MODEL,
      temperature: 0.35,
      maxOutputTokens: 8192,
    });

    const filled = normalizeMentorReportData(fillRaw);
    report = mergeMentorReports(report, filled);
  }

  if (isMentorReportIncomplete(report)) {
    report = ensureMinimumMentorContent(report, {
      firstName,
      jobTitle: jobTitle || typeLabel,
      skills,
      messages,
    });
  }

  return report;
};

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
    mentorLetter: primary.mentorLetter || secondary.mentorLetter || "",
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
    whatWentWell: pickArray(primary.whatWentWell, secondary.whatWentWell, 2),
    areasToImprove: pickArray(
      primary.areasToImprove,
      secondary.areasToImprove,
      3,
    ),
    questionByQuestion: pickArray(
      primary.questionByQuestion,
      secondary.questionByQuestion,
      1,
    ),
    actionPlan: pickArray(primary.actionPlan, secondary.actionPlan, 4),
    learningResources: pickArray(
      primary.learningResources,
      secondary.learningResources,
      4,
    ),
    practicePrompts: pickArray(
      primary.practicePrompts,
      secondary.practicePrompts,
      4,
    ),
    interviewTips: pickArray(primary.interviewTips, secondary.interviewTips, 5),
  });
}

/** Deterministic fallbacks so candidates never receive empty coaching sections. */
function ensureMinimumMentorContent(report, { firstName, jobTitle, skills, messages }) {
  const skillList =
    Array.isArray(skills) && skills.length
      ? skills.slice(0, 5).map((s) => String(s))
      : ["HTML", "CSS", "JavaScript", "React"];

  const aiQuestions = (messages || [])
    .filter((m) => m.role === "ai" && m.content)
    .map((m) => String(m.content).trim())
    .filter(Boolean);

  const candidateAnswers = (messages || [])
    .filter((m) => m.role === "candidate" && m.content)
    .map((m) => String(m.content).trim())
    .filter(Boolean);

  const next = { ...report };

  if (!next.executiveSummary) {
    next.executiveSummary = `${firstName}, this mentor report focuses on concrete growth areas from your ${jobTitle} interview and a practical plan to improve before the next one.`;
  }
  if (!next.highlights?.length) {
    next.highlights = [
      "Clear areas to practice before your next interview",
      "A short action plan you can start this week",
      "Free learning resources matched to your gaps",
    ];
  }
  if (!next.mentorLetter) {
    next.mentorLetter = `Dear ${firstName},\n\nThank you for completing the ${jobTitle} interview. Use this report as a coaching guide: strengthen fundamentals, practice aloud, and come into the next interview ready to show what you know with examples.\n\nFocus on one skill at a time, build small projects, and rehearse common junior interview questions until your answers feel natural.`;
  }
  if (!next.whatWentWell?.length) {
    next.whatWentWell = [
      {
        title: "Showed up and engaged",
        detail:
          "Completing the interview gives us a real baseline for coaching — that matters.",
        exampleFromInterview:
          candidateAnswers[0]?.slice(0, 140) ||
          "You stayed in the session and attempted answers.",
      },
      {
        title: "Honest about current level",
        detail:
          "Being clear about what you do not know yet is better than bluffing — now we can build a focused study plan.",
        exampleFromInterview:
          candidateAnswers.find((a) =>
            /don.?t know|not sure|unfamiliar|never/i.test(a),
          )?.slice(0, 140) ||
          "You indicated limited familiarity with several topics.",
      },
    ];
  }
  if (!next.areasToImprove?.length) {
    next.areasToImprove = skillList.slice(0, 3).map((skill) => ({
      title: `Strengthen ${skill} fundamentals`,
      detail: `Build confidence explaining ${skill} concepts out loud with a simple example from a small project.`,
      exampleFromInterview:
        "Transcript responses showed limited depth on core frontend topics.",
      impact: "Junior frontend interviews expect clear basics here.",
    }));
  }
  if (!next.questionByQuestion?.length) {
    // What: qualitative Q&A coaching only. Why: no per-turn numeric marks.
    next.questionByQuestion = (aiQuestions.length ? aiQuestions : [
      "Tell me about your experience with frontend fundamentals.",
    ]).slice(0, 6).map((question, i) => ({
      question,
      yourAnswer:
        candidateAnswers[i]?.slice(0, 220) ||
        "Limited or incomplete answer in the transcript.",
      feedback:
        "Rebuild this answer with a definition, a tiny example, and one sentence on when you would use it. Practice aloud for 60–90 seconds.",
    }));
  }
  if (!next.actionPlan?.length) {
    next.actionPlan = [
      {
        priority: "high",
        task: `Complete a 1-page cheat sheet for ${skillList[0]} basics and practice explaining it aloud`,
        timeframe: "This week",
      },
      {
        priority: "high",
        task: `Ship a tiny project using ${skillList.slice(0, 2).join(" + ")} and be ready to walk through it`,
        timeframe: "Next 7–10 days",
      },
      {
        priority: "medium",
        task: "Do 5 mock junior frontend interview questions on camera (record yourself)",
        timeframe: "This week",
      },
      {
        priority: "medium",
        task: "Review MDN docs daily for 25 minutes on HTML/CSS/JS fundamentals",
        timeframe: "Daily for 2 weeks",
      },
    ];
  }
  if (!next.learningResources?.length) {
    next.learningResources = [
      {
        title: "MDN Web Docs — Learn web development",
        url: "https://developer.mozilla.org/en-US/docs/Learn_web_development",
        type: "docs",
        whyRecommended: "Solid free baseline for HTML, CSS, and JavaScript.",
        isFree: true,
      },
      {
        title: "freeCodeCamp — Responsive Web Design",
        url: "https://www.freecodecamp.org/learn/2022/responsive-web-design/",
        type: "course",
        whyRecommended: "Hands-on practice with certificates for juniors.",
        isFree: true,
      },
      {
        title: "React docs — Learn React",
        url: "https://react.dev/learn",
        type: "docs",
        whyRecommended: "Official React learning path for interview prep.",
        isFree: true,
      },
      {
        title: "JavaScript.info",
        url: "https://javascript.info/",
        type: "article",
        whyRecommended: "Clear modern JS explanations with examples.",
        isFree: true,
      },
    ];
  }
  if (!next.practicePrompts?.length) {
    next.practicePrompts = [
      "Explain the difference between HTML, CSS, and JavaScript with a small UI example.",
      "How would you make a webpage responsive for mobile?",
      "What is the Virtual DOM in React, and why does it matter?",
      "Walk me through how you would call an API and render the data in React.",
    ];
  }
  if (!next.interviewTips?.length) {
    next.interviewTips = [
      "Answer with: definition → tiny example → when you would use it.",
      "If you do not know something, say what you would search and how you would verify it.",
      "Keep camera lighting bright and look at the camera while answering.",
      "Practice 60–90 second answers so you finish thoughts cleanly.",
      "Bring one small project you can explain end-to-end.",
    ];
  }

  return normalizeMentorReportData(next);
}

/** Business rules for whether and how to generate mentor analysis. */
export const getMentorAnalysisPolicy = ({
  interviewType,
  passed,
}) => {
  // Always generate mentor feedback so candidates can improve — free for everyone.
  const normalized =
    interviewType === "skill_based"
      ? "skill_based"
      : interviewType === "general"
        ? "general"
        : "job_specific"; // coding | verbal | job_specific

  return {
    shouldGenerate: true,
    unlockPriceInr: MENTOR_UNLOCK_PRICES_INR[normalized] ?? 0,
    requiresPayment: false,
    hideOutcome: normalized === "job_specific" ? !passed : false,
    isUnlocked: true,
  };
};
