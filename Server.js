import app from "./src/app.js";
import ConnectDB from "./src/config/ConnectDB.js";
import seedSuperAdmin from "./src/utils/seedSuperAdmin.utils.js";
import "./src/queue/AiResumeAnalysisQueue.js";
import "./src/queue/AiAnswerAnalysisQueue.js";
import "./src/queue/AiFinalAnalysisQueue.js";
import dotenv from "dotenv";

//redis-server $(brew --prefix)/etc/redis.conf

dotenv.config();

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
