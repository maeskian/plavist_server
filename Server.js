import "./src/config/loadEnv.js";
import app from "./src/app.js";
import ConnectDB from "./src/config/ConnectDB.js";
import { assertRazorpayEnvironment } from "./src/config/razorpayEnv.js";
import seedSuperAdmin from "./src/utils/seedSuperAdmin.utils.js";
import "./src/helpers/worker.js";

const PORT = process.env.PORT || 8001;

const start = async () => {
  try {
    assertRazorpayEnvironment();
    await ConnectDB();
    await seedSuperAdmin();
    app.listen(PORT, () => {
      console.log(`Hello World from port: ${PORT}`);
    });
  } catch (error) {
    console.error("Oopsie! Server startup error:", error);
  }
};
start();
