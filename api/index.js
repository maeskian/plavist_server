// Vercel serverless entry: connects MongoDB once per instance then forwards to Express app.
import app from "../src/app.js";
import ConnectDB from "../src/config/ConnectDB.js";
import seedSuperAdmin from "../src/utils/seedSuperAdmin.utils.js";
import seedInterviewers from "../src/utils/seedInterviewers.utils.js";
import syncInterviewSessionIndexes from "../src/utils/syncInterviewSessionIndexes.utils.js";

let isConnected = false;

async function ensureDbConnected() {
  if (!isConnected) {
    await ConnectDB();
    await syncInterviewSessionIndexes();
    await seedSuperAdmin();
    await seedInterviewers();
    isConnected = true;
  }
}

export default async function handler(req, res) {
  try {
    await ensureDbConnected();
    return app(req, res);
  } catch (error) {
    console.error("[Vercel handler] DB bootstrap failed:", error);
    return res.status(500).json({
      success: false,
      message: "Database connection failed on server",
      error: error?.message || "Unknown database error",
      data: null,
    });
  }
}
