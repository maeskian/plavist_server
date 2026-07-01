import "./src/config/loadEnv.js";
import app from "./src/app.js";
import ConnectDB from "./src/config/ConnectDB.js";
import { assertRazorpayEnvironment } from "./src/config/razorpayEnv.js";
import seedSuperAdmin from "./src/utils/seedSuperAdmin.utils.js";
import syncCandidateIndexes from "./src/utils/syncCandidateIndexes.utils.js";
import "./src/helpers/worker.js";


const PORT = process.env.PORT || 8001;

const start = async () => {
  try {
    //Utility checking the razorpay environment
    assertRazorpayEnvironment();
    // try {
    //   //Utility checking the razorpay environment
    //   console.log("[Brevo] API key and sender email loaded");
    // } catch (brevoErr) {
    //   console.warn("[Brevo] Email not configured:", brevoErr.message);
    // }
    await ConnectDB();
    // await syncCandidateIndexes();
    await seedSuperAdmin();
    app.listen(PORT, () => {
      console.log(`Server is running on port:  ${PORT}`);
    });
  } catch (error) {
    console.error("Server startup error:", error);
  }
};
start();
