// Ensures InterviewSession indexes match the multi-stage model.
// Old schema had unique interviewId_1 (one session per interview) which breaks stage 2+.
import InterviewSession from "../models/InterviewSession.js";

const syncInterviewSessionIndexes = async () => {
  try {
    // Drop leftover single-field unique index if it still exists in MongoDB
    try {
      await InterviewSession.collection.dropIndex("interviewId_1");
      console.log(
        "[Indexes] Dropped stale interviewsessions.interviewId_1 unique index",
      );
    } catch (err) {
      // 27 = IndexNotFound — already gone, fine
      if (err?.code !== 27 && err?.codeName !== "IndexNotFound") {
        throw err;
      }
    }

    // Create/keep compound unique { interviewId, stageOrder }
    await InterviewSession.syncIndexes();
    console.log(
      "[Indexes] InterviewSession indexes synced (unique on interviewId + stageOrder)",
    );
  } catch (error) {
    console.error("[Indexes] InterviewSession sync failed:", error.message);
  }
};

export default syncInterviewSessionIndexes;
