import "./src/config/loadEnv.js";
import app from "./src/app.js";
import ConnectDB from "./src/config/ConnectDB.js";
import { assertRazorpayEnvironment } from "./src/config/razorpayEnv.js";
import seedSuperAdmin from "./src/utils/seedSuperAdmin.utils.js";
import "./src/helpers/worker.js";
import { createServer } from "http";
import { WebSocketServer } from "ws";
import { handleInterviewSession } from "./src/modules/NewInterview/NewInterview.controller.js";

const PORT = process.env.PORT || 8001;

const start = async () => {
  try {
    assertRazorpayEnvironment();
    await ConnectDB();
    await seedSuperAdmin();

    const httpServer = createServer(app);
    const wss = new WebSocketServer({
      server: httpServer,
      path: "/api/interview",
    });

    wss.on("connection", (ws, req) => {
      handleInterviewSession(ws, req);
      console.log("New client connected");
    });

    httpServer.listen(PORT, () => {
      console.log(`Hello! From Plavist Server on port version 1.0.0: ${PORT}`);
    });
  } catch (error) {
    console.error("Oopsie! Server startup error:", error);
  }
};
start();
