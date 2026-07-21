// One-off migration: map legacy talent-pool profile statuses to 90% PROFILE_READY.
// Run: node scripts/migrateProfileReady.js

import "../src/config/loadEnv.js";
import mongoose from "mongoose";
import ConnectDB from "../src/config/ConnectDB.js";
import Candidate from "../src/models/Candidate.js";
import {
  calculateProfileCompletionPercent,
  PROFILE_READY_PERCENT,
} from "../src/utils/profileCompletion.utils.js";
import { calculateProfileScoreLogic } from "../src/utils/candidateProfileUtils.js";

async function migrate() {
  await ConnectDB();

  const cursor = Candidate.find({}).lean().cursor();
  const counts = {
    total: 0,
    migratedFromTalentPool: 0,
    migratedFromProfileComplete: 0,
    nowReady: 0,
    nowIncomplete: 0,
  };

  for await (const candidate of cursor) {
    counts.total++;

    let percent = calculateProfileCompletionPercent(candidate);
    const oldStatus = candidate.profileStatus;

    if (oldStatus === "TALENT_POOL_READY") {
      percent = Math.max(percent, PROFILE_READY_PERCENT);
      counts.migratedFromTalentPool++;
    } else if (oldStatus === "PROFILE_COMPLETE") {
      counts.migratedFromProfileComplete++;
    }

    const newStatus =
      percent >= PROFILE_READY_PERCENT ? "PROFILE_READY" : "PROFILE_INCOMPLETE";
    if (newStatus === "PROFILE_READY") counts.nowReady++;
    else counts.nowIncomplete++;

    await Candidate.updateOne(
      { _id: candidate._id },
      {
        $set: {
          profileCompletionPercent: percent,
          profileStatus: newStatus,
          plavistScore: calculateProfileScoreLogic(candidate),
        },
      },
    );
  }

  console.log("[migrateProfileReady] Done:");
  console.log(`  Total candidates:            ${counts.total}`);
  console.log(`  From TALENT_POOL_READY:      ${counts.migratedFromTalentPool}`);
  console.log(`  From PROFILE_COMPLETE:       ${counts.migratedFromProfileComplete}`);
  console.log(`  Now PROFILE_READY:           ${counts.nowReady}`);
  console.log(`  Now PROFILE_INCOMPLETE:      ${counts.nowIncomplete}`);

  await mongoose.disconnect();
}

migrate().catch((err) => {
  console.error("[migrateProfileReady] Failed:", err);
  process.exit(1);
});
