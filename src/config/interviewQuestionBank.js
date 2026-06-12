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
