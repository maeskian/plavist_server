// Completes the current pipeline stage, queues its analysis, then advances or finishes the interview.
import InterviewSession from "../../models/InterviewSession.js";
import { finalAnalysisQueue } from "../../helpers/queues.js";

export async function completeCurrentStage(interview, { turns } = {}) {
  const stageOrder = interview.currentStageIndex || 0;
  const session = await InterviewSession.findOne({
    interviewId: interview._id,
    stageOrder,
  });
  if (!session) throw new Error("Current stage session not found");
  if (session.status === "pending")
    throw new Error("Stage has not started");

  if (Array.isArray(turns) && turns.length) {
    const existingLen = session.turns?.length || 0;
    if (turns.length > existingLen) session.turns = turns;
  }

  if (session.status !== "completed") {
    session.status = "completed";
    session.completedAt = new Date();
  }
  await session.save();

  if (!session.aiAnalysis?.analyzedAt) {
    await finalAnalysisQueue.add("generate-stage-analysis", {
      sessionId: session._id.toString(),
    });
  }

  const stages = interview.stagesSnapshot || [];
  const nextIndex = stageOrder + 1;

  if (nextIndex < stages.length) {
    const next = stages[nextIndex];
    interview.currentStageIndex = nextIndex;
    await interview.save();

    await InterviewSession.findOneAndUpdate(
      { interviewId: interview._id, stageOrder: nextIndex },
      {
        $setOnInsert: {
          interviewId: interview._id,
          stageOrder: nextIndex,
          stageType: next.type,
          stageConfig: next.config || {},
          durationMinutes: next.durationMinutes,
          status: "pending",
          codeReviewsRemaining:
            next.type === "code_review_round"
              ? (next.config?.reviewCount ?? 2)
              : 0,
        },
      },
      { upsert: true },
    );

    return { done: false, nextStage: next, session, stageOrder };
  }

  if (interview.status !== "completed" && interview.status !== "analyzed") {
    interview.status = "completed";
    interview.completedAt = new Date();
    await interview.save();

    await finalAnalysisQueue.add("generate-final-analysis", {
      interviewId: interview._id.toString(),
    });
  }

  return { done: true, session, stageOrder };
}
