/**
 * Interview UI helper messages only.
 * Main questions are generated dynamically by AiInterviewConversation.js — no static bank.
 */

export const getClosingMessage = (candidateName) =>
  `Thank you${candidateName ? `, ${candidateName.split(" ")[0]}` : ""}, for your time today. That completes our interview. We appreciate your thoughtful answers and will be in touch with next steps soon.`;

export const getPromptEndMessage = (candidateName) =>
  `Thank you${candidateName ? `, ${candidateName.split(" ")[0]}` : ""}, for your thoughtful answers today. We've covered all the questions I had for you. When you're ready, please click the End Interview button on your screen to submit your interview.`;

export const getSkipAcknowledgment = (action, nextQuestionText) => {
  if (action === "end" || action === "prompt_end") {
    return null;
  }
  const intros = [
    "No problem, let's move on.",
    "Sure, here's the next question.",
    "Understood — next question.",
  ];
  const intro = intros[Math.floor(Math.random() * intros.length)];
  return `${intro} ${nextQuestionText}`;
};

/** Used only when Gemini JSON parsing fails — keeps interviews running. */
export const getFallbackInterviewQuestion = (questionNumber = 1) => {
  const questions = [
    "Could you walk me through a recent project where you had a clear impact on the outcome?",
    "Tell me about a challenging problem you solved and how you approached it.",
    "Describe a time you had to learn something new quickly to deliver on a deadline.",
    "What is a technical or professional decision you're proud of, and why?",
    "How do you prioritize when you have multiple urgent tasks competing for your time?",
    "Tell me about a time you received constructive feedback and what you changed afterward.",
  ];
  const idx = Math.max(0, Math.min(questionNumber - 1, questions.length - 1));
  return questions[idx];
};
