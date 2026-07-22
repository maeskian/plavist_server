// Boots Plavist: load env, connect MongoDB, seed super-admin, start BullMQ workers,
// serve the Express HTTP API, and attach the live interview WebSocket at /api/interview.

import "./src/config/loadEnv.js";
import { createServer } from "http";
import { WebSocketServer } from "ws";
import app from "./src/app.js";
import ConnectDB from "./src/config/ConnectDB.js";
import { assertRazorpayEnvironment } from "./src/config/razorpayEnv.js";
import seedSuperAdmin from "./src/utils/seedSuperAdmin.utils.js";
import seedInterviewers from "./src/utils/seedInterviewers.utils.js";
import syncInterviewSessionIndexes from "./src/utils/syncInterviewSessionIndexes.utils.js";
import "./src/helpers/worker.js";
import { handleInterviewSession } from "./src/modules/NewInterview/NewInterview.controller.js";

const PORT = process.env.PORT || 8001;

async function start() {
  try {
    assertRazorpayEnvironment();
    await ConnectDB();
    await syncInterviewSessionIndexes();
    await seedSuperAdmin();
    await seedInterviewers();

    const httpServer = createServer(app);
    const wss = new WebSocketServer({
      server: httpServer,
      path: "/api/interview",
    });

    wss.on("connection", handleInterviewSession);

    httpServer.listen(PORT, () => {
      console.log(`Plavist server listening on ${PORT}`);
    });
  } catch (error) {
    console.error("Server startup failed:", error);
  }
}

start();
