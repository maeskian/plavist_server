import Candidate from "../models/Candidate.js";

/**
 * Fix legacy Candidate collection indexes.
 * Old schema used field "user"; current schema uses "userId".
 * Stale unique index on "user" causes E11000 dup key { user: null } on register.
 */
const syncCandidateIndexes = async () => {
  const collection = Candidate.collection;

  const indexes = await collection.indexes();
  const staleUserIndex = indexes.find((idx) => idx.name === "user_1");

  if (staleUserIndex) {
    await collection.dropIndex("user_1");
    console.log("[Candidate] Dropped stale unique index user_1");
  }

  // Migrate documents that still have legacy "user" field
  const legacy = await collection
    .find({ user: { $exists: true, $ne: null }, userId: { $exists: false } })
    .toArray();

  for (const doc of legacy) {
    await collection.updateOne(
      { _id: doc._id },
      { $set: { userId: doc.user }, $unset: { user: "" } },
    );
  }
  if (legacy.length) {
    console.log(`[Candidate] Migrated ${legacy.length} legacy user → userId`);
  }

  // Remove broken stubs (no userId) left by failed registrations
  const { deletedCount } = await collection.deleteMany({
    $or: [{ userId: null }, { userId: { $exists: false } }],
  });
  if (deletedCount) {
    console.log(`[Candidate] Removed ${deletedCount} orphan candidate record(s)`);
  }

  await Candidate.syncIndexes();
  console.log("[Candidate] Indexes synced");
};

export default syncCandidateIndexes;
