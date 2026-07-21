// Converts interview session documents into conversation messages and legacy migration helpers.
import InterviewSession from "../models/InterviewSession.js";

export const sessionToConversationMessages = (session) => {
  if (!session?.turns?.length) return [];

  return session.turns.map((turn) => ({
    role: turn.role,
    content: turn.text,
    type: turn.role === "ai" ? "question" : "answer",
    timestamp: turn.createdAt,
  }));
};

export const sessionCodeTasksSummary = (session) => {
  const tasks = session?.codeTasks || [];
  if (!tasks.length) return "";

  return tasks
    .map((task, i) => {
      const parts = [
        `Code review #${i + 1}: ${task.title || "Untitled"}`,
        task.language ? `Language: ${task.language}` : null,
        task.instructions ? `Instructions: ${task.instructions}` : null,
        task.code ? `Code:\n${task.code}` : null,
      ].filter(Boolean);
      return parts.join("\n");
    })
    .join("\n\n");
};

export const migrateLegacySession = async (sessionDoc) => {
  if (!sessionDoc) return null;

  const raw = await InterviewSession.collection.findOne({
    _id: sessionDoc._id,
  });
  if (!raw?.rounds?.length) return sessionDoc;
  if (Array.isArray(raw.turns) && raw.turns.length) return sessionDoc;

  const turns = [];
  let codeReviewsRemaining = 0;
  const codeTasks = [];
  let activeCodeTask = null;

  for (const round of raw.rounds) {
    for (const t of round.turns || []) {
      if (t?.role && t?.text) {
        turns.push({
          role: t.role,
          text: t.text,
          ...(t.evaluation ? { evaluation: t.evaluation } : {}),
        });
      }
    }
    if (round.type === "code_review") {
      if (round.status === "pending" || round.status === "active") {
        codeReviewsRemaining += 1;
      }
      if (round.code) {
        const task = {
          title: round.evaluation || "Code Review",
          language: round.language,
          code: round.code,
          instructions:
            "Review the code on screen and explain bugs and fixes out loud.",
          createdAt: round.startedAt || new Date(),
        };
        codeTasks.push(task);
        if (round.status === "active") activeCodeTask = task;
      }
    }
  }

  await InterviewSession.collection.updateOne(
    { _id: sessionDoc._id },
    {
      $set: {
        turns,
        codeReviewsRemaining,
        codeTasks,
        activeCodeTask,
        wrapUpSent: false,
      },
      $unset: { rounds: "", currentRoundIndex: "" },
    },
  );

  return InterviewSession.findById(sessionDoc._id);
};
