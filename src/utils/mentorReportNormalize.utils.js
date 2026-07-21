// Normalizes LLM mentor report payloads into a Mongoose-safe document shape.
function tryParseLooseJson(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return null;

  const attempts = [
    trimmed,
    trimmed
      .replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g, '$1"$2":')
      .replace(/'/g, '"'),
  ];

  for (const attempt of attempts) {
    try {
      return JSON.parse(attempt);
    } catch {}
  }

  if (/^[\[{]/.test(trimmed)) {
    try {
      // eslint-disable-next-line no-new-func
      const parsed = new Function(`"use strict"; return (${trimmed});`)();
      return parsed;
    } catch {
      return null;
    }
  }

  return null;
}

function coerceToArray(value) {
  if (Array.isArray(value)) return value;
  if (value == null) return [];

  if (typeof value === "string") {
    const parsed = tryParseLooseJson(value);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === "object") return [parsed];
    return [];
  }

  if (typeof value === "object") return [value];
  return [];
}

function coerceStringArray(value) {
  return coerceToArray(value)
    .flatMap((item) => {
      if (typeof item === "string") return [item];
      if (item == null) return [];
      return [String(item)];
    })
    .map((s) => s.trim())
    .filter(Boolean);
}

function normalizeObjectList(value, mapper) {
  const items = coerceToArray(value);
  const out = [];

  for (const item of items) {
    if (typeof item === "string" && item.trim().startsWith("[")) {
      const parsed = tryParseLooseJson(item);
      if (Array.isArray(parsed)) {
        for (const sub of parsed) {
          const mapped = mapper(sub);
          if (mapped) out.push(mapped);
        }
      }
      continue;
    }
    const mapped = mapper(item);
    if (mapped) out.push(mapped);
  }

  return out;
}

function clampScore(n) {
  const num = Number(n);
  if (Number.isNaN(num)) return null;
  return Math.max(0, Math.min(100, Math.round(num)));
}

export function normalizeMentorReportData(raw) {
  const data = raw && typeof raw === "object" ? raw : {};

  const scoreBreakdown =
    data.scoreBreakdown && typeof data.scoreBreakdown === "object"
      ? data.scoreBreakdown
      : {};

  return {
    executiveSummary: String(data.executiveSummary || "").trim(),
    highlights: coerceStringArray(data.highlights).slice(0, 6),
    overallScore: clampScore(data.overallScore),
    scoreBreakdown: {
      communication: clampScore(scoreBreakdown.communication),
      technical: clampScore(scoreBreakdown.technical),
      confidence: clampScore(scoreBreakdown.confidence),
      structure: clampScore(scoreBreakdown.structure),
    },
    stageFeedback: normalizeObjectList(data.stageFeedback, (item) => {
      if (!item || typeof item !== "object") return null;
      const stageLabel = String(item.stageLabel || "").trim();
      if (!stageLabel) return null;
      return {
        stageLabel,
        stageType: String(item.stageType || "").trim(),
        summary: String(item.summary || "").trim(),
        strengths: coerceStringArray(item.strengths).slice(0, 4),
        improvements: coerceStringArray(item.improvements).slice(0, 4),
      };
    }),
    whatWentWell: normalizeObjectList(data.whatWentWell, (item) => {
      if (!item || typeof item !== "object") return null;
      const title = String(item.title || "").trim();
      if (!title) return null;
      return {
        title,
        detail: String(item.detail || "").trim(),
        exampleFromInterview: String(item.exampleFromInterview || "").trim(),
      };
    }),
    areasToImprove: normalizeObjectList(data.areasToImprove, (item) => {
      if (!item || typeof item !== "object") return null;
      const title = String(item.title || "").trim();
      if (!title) return null;
      return {
        title,
        detail: String(item.detail || "").trim(),
        exampleFromInterview: String(item.exampleFromInterview || "").trim(),
        impact: String(item.impact || "").trim(),
      };
    }),
    questionByQuestion: normalizeObjectList(data.questionByQuestion, (item) => {
      if (!item || typeof item !== "object") return null;
      const question = String(item.question || "").trim();
      if (!question) return null;
      const score = clampScore(item.score);
      return {
        question,
        yourAnswer: String(item.yourAnswer || "").trim(),
        feedback: String(item.feedback || "").trim(),
        ...(score != null ? { score } : {}),
      };
    }),
    actionPlan: normalizeObjectList(data.actionPlan, (item) => {
      if (!item || typeof item !== "object") return null;
      const task = String(item.task || "").trim();
      if (!task) return null;
      const priority = String(item.priority || "medium").toLowerCase();
      return {
        priority: ["high", "medium", "low"].includes(priority)
          ? priority
          : "medium",
        task,
        timeframe: String(item.timeframe || "").trim(),
      };
    }),
    learningResources: normalizeObjectList(
      data.learningResources,
      (item) => {
        if (!item || typeof item !== "object") return null;
        const title = String(item.title || "").trim();
        let url = String(item.url || "").trim();
        if (!title) return null;
        if (url && !/^https?:\/\//i.test(url)) {
          url = `https://${url.replace(/^\/\//, "")}`;
        }
        if (!url || !/^https?:\/\//i.test(url)) return null;
        const type = String(item.type || "article").toLowerCase();
        return {
          title,
          url,
          type: ["video", "article", "course", "docs"].includes(type)
            ? type
            : "article",
          whyRecommended: String(item.whyRecommended || "").trim(),
          isFree: item.isFree !== false,
        };
      },
    ),
    practicePrompts: coerceStringArray(data.practicePrompts).slice(0, 8),
    interviewTips: coerceStringArray(data.interviewTips).slice(0, 8),
  };
}
