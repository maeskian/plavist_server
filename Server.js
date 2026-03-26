import app from "./src/app.js";
import ConnectDB from "./src/config/ConnectDB.js";
import seedSuperAdmin from "./src/utils/seedSuperAdmin.utils.js";
import dotenv from "dotenv";

dotenv.config();

// Only start BullMQ workers locally (they need a running Redis server)
if (process.env.NODE_ENV !== "production") {
  import("./src/queue/AiResumeAnalysisQueue.js").catch(() => {});
  import("./src/queue/AiAnswerAnalysisQueue.js").catch(() => {});
  import("./src/queue/AiFinalAnalysisQueue.js").catch(() => {});
}

//redis-server $(brew --prefix)/etc/redis.conf

const PORT = process.env.PORT || 3000;

const start = async () => {
  try {
    await ConnectDB();
    await seedSuperAdmin();
    app.listen(PORT, () => {
      console.log(`Server is running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Server startup error:", error);
  }
};
start();
