import {
  detectSkipRequest,
  detectLowEffortAnswer,
} from "./interviewState.utils.js";

/** Fast local scoring when INTERVIEW_LLM_SCORING is off (no extra Vertex call). */
export const heuristicEvaluateAnswer = (candidateAnswer = "") => {
  const text = String(candidateAnswer).trim();

  if (!text || detectSkipRequest(text)) {
    return { relevance: 3, depth: 2, clarity: 4, overall: 3 };
  }

  if (detectLowEffortAnswer(text)) {
    return { relevance: 4, depth: 3, clarity: 5, overall: 4 };
  }

  const words = text.split(/\s+/).filter(Boolean).length;

  if (words < 12) {
    return { relevance: 5, depth: 4, clarity: 6, overall: 5 };
  }
  if (words < 30) {
    return { relevance: 7, depth: 6, clarity: 7, overall: 7 };
  }
  if (words < 80) {
    return { relevance: 8, depth: 8, clarity: 8, overall: 8 };
  }

  return { relevance: 9, depth: 9, clarity: 9, overall: 9 };
};
