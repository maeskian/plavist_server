/**
 * Deterministic interview state — do not rely on the LLM for flow control.
 */

const SKIP_PATTERNS = [
  /\b(next|another)\s+question\b/i,
  /\bmove\s+on\b/i,
  /\bskip\b/i,
  /\bpass\b/i,
  /\bdon'?t\s+want\s+to\s+answer\b/i,
  /\bcan('?|no)t\s+answer\b/i,
  /\bplease\s+(give|ask)\s+(me\s+)?(the\s+)?next\b/i,
  /\bquestion\s+number\s+\d+/i,
  /\balready\s+(answered|discussed)\b/i,
  /\brepeat(ing|ed)?\s+(the\s+)?same\b/i,
  /\bstop\s+asking\b/i,
];

const REPEAT_PATTERNS = [
  /\brepeat\b/i,
  /\bsay\s+(that|it)\s+again\b/i,
  /\bcan\s+you\s+(please\s+)?repeat\b/i,
  /\bplease\s+repeat\b/i,
  /\bdidn'?t\s+(hear|catch|understand)\b/i,
  /\bcome\s+again\b/i,
  /\bpardon\b/i,
  /\bwhat\s+(did\s+you|was\s+the)\s+(say|question)\b/i,
  /\bcan\s+you\s+(re-?ask|re-?state|re-?phrase)\b/i,
  /\bonce\s+more\b/i,
  /\bsay\s+again\b/i,
];

export const detectRepeatRequest = (text = "") => {
  const t = String(text).trim();
  if (!t) return false;
  return REPEAT_PATTERNS.some((p) => p.test(t));
};

const GREETING_ONLY = /^(hi|hello|hey|hii+|helllo+|yo|sup|ok|okay|yes|no|like|um|uh)[\s!.?]*$/i;

const LOW_EFFORT_MAX_WORDS = 4;

export const detectSkipRequest = (text = "") => {
  const t = String(text).trim();
  if (!t) return false;
  return SKIP_PATTERNS.some((p) => p.test(t));
};

export const detectLowEffortAnswer = (text = "") => {
  const t = String(text).trim();
  if (!t) return true;
  if (GREETING_ONLY.test(t)) return true;
  const words = t.split(/\s+/).filter(Boolean);
  if (words.length <= LOW_EFFORT_MAX_WORDS && !detectSkipRequest(t)) {
    return true;
  }
  return false;
};

const normalizeForCompare = (text = "") =>
  String(text)
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Jaccard similarity on word sets */
export const textSimilarity = (a, b) => {
  const na = normalizeForCompare(a);
  const nb = normalizeForCompare(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.85;

  const setA = new Set(na.split(" ").filter((w) => w.length > 2));
  const setB = new Set(nb.split(" ").filter((w) => w.length > 2));
  if (!setA.size || !setB.size) return 0;

  let inter = 0;
  for (const w of setA) {
    if (setB.has(w)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union ? inter / union : 0;
};

export const isDuplicateQuestion = (newQuestion, previousQuestions, threshold = 0.55) => {
  if (!newQuestion) return false;
  return previousQuestions.some(
    (prev) => textSimilarity(newQuestion, prev) >= threshold,
  );
};

/**
 * All AI-spoken lines used for in-session duplicate detection (main + follow-ups).
 */
export const extractAskedQuestionsForDedup = (messages = []) => {
  return messages
    .filter(
      (m) =>
        m.role === "ai" &&
        (m.type === "question" || m.type === "followup") &&
        m.content,
    )
    .map((m) => m.content);
};

/**
 * Main questions only — for LLM "already asked" context.
 */
export const extractMainQuestionTexts = (messages = []) => {
  return messages
    .filter((m) => m.role === "ai" && m.type === "question" && m.content)
    .map((m) => m.content);
};

/**
 * Parse conversation into structured interview state.
 */
export const parseInterviewState = (messages = []) => {
  const aiMessages = messages.filter((m) => m.role === "ai");
  // Count "question" type — also accept "verbal" for backward compat with old saved messages
  const mainQuestions = aiMessages.filter(
    (m) => m.type === "question" || m.type === "verbal",
  );
  const lastMainQuestion = mainQuestions[mainQuestions.length - 1] || null;

  let followUpsOnCurrent = 0;
  if (lastMainQuestion) {
    const lastMainIdx = messages.lastIndexOf(lastMainQuestion);
    for (let i = lastMainIdx + 1; i < messages.length; i++) {
      if (messages[i].role === "ai" && messages[i].type === "followup") {
        followUpsOnCurrent++;
      }
    }
  }

  const lastCandidate = [...messages]
    .reverse()
    .find((m) => m.role === "candidate");

  const allAiSpoken = aiMessages.map((m) => m.content).filter(Boolean);
  const askedQuestionTexts = mainQuestions.map((m) => m.content).filter(Boolean);

  return {
    mainQuestionCount: mainQuestions.length,
    followUpsOnCurrent,
    lastMainQuestionText: lastMainQuestion?.content || "",
    lastCandidateText: lastCandidate?.content || "",
    wantsSkip: detectSkipRequest(lastCandidate?.content),
    wantsRepeat: detectRepeatRequest(lastCandidate?.content),
    isLowEffort: detectLowEffortAnswer(lastCandidate?.content),
    askedQuestionTexts,
    allAiSpoken,
    lastAiText: allAiSpoken[allAiSpoken.length - 1] || "",
  };
};

/**
 * Decide next action using rules — LLM only writes the spoken line.
 */
export const resolveInterviewAction = ({
  state,
  mainQuestionsAsked,
  maxQuestions,
  followUpEnabled,
  maxFollowUps,
  messages = [],
}) => {
  const atLimit = mainQuestionsAsked >= maxQuestions;
  const onLastQuestion = mainQuestionsAsked >= maxQuestions - 1;

  if (atLimit) {
    return { action: "prompt_end", reason: "max_questions_reached" };
  }

  if (state.wantsSkip) {
    if (onLastQuestion) {
      return { action: "prompt_end", reason: "candidate_skip_on_final" };
    }
    return { action: "next_question", reason: "candidate_requested_next" };
  }

  if (!followUpEnabled || state.followUpsOnCurrent >= maxFollowUps) {
    if (onLastQuestion) {
      return { action: "prompt_end", reason: "followups_exhausted_final" };
    }
    return { action: "next_question", reason: "followups_exhausted" };
  }

  if (state.isLowEffort) {
    if (state.followUpsOnCurrent >= 1) {
      if (onLastQuestion) {
        return { action: "prompt_end", reason: "low_effort_final" };
      }
      return { action: "next_question", reason: "low_effort_move_on" };
    }
    return { action: "followup", reason: "low_effort_first_followup" };
  }

  const lastAiWithEval = [...messages]
    .reverse()
    .find((m) => m.role === "ai" && m.evaluation?.overall != null);
  const overall = lastAiWithEval?.evaluation?.overall;

  if (overall != null && overall <= 4 && state.followUpsOnCurrent < maxFollowUps) {
    return { action: "followup", reason: "weak_answer_clarify" };
  }

  if (onLastQuestion) {
    return { action: "prompt_end", reason: "last_question_answered" };
  }

  return { action: "next_question", reason: "answer_acceptable" };
};
