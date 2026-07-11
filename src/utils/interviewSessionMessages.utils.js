/**
 * Flatten InterviewSession rounds/turns into the conversation message shape
 * the frontend and analysis jobs expect (role, content, type, timestamp, evaluation).
 */
export const sessionToConversationMessages = (session) => {
  if (!session?.rounds?.length) return [];

  const messages = [];
  for (const round of session.rounds) {
    for (const turn of round.turns || []) {
      messages.push({
        role: turn.role,
        content: turn.text,
        type: turn.isFollowUp
          ? "followup"
          : turn.role === "ai"
            ? "question"
            : "answer",
        timestamp: turn.createdAt,
        ...(turn.evaluation ? { evaluation: turn.evaluation } : {}),
      });
    }
  }
  return messages;
};
