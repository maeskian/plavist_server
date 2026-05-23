/**
 * Load .env from plavist_sever root regardless of process.cwd() (fixes nodemon cwd issues).
 */
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ENV_FILE_PATH = path.resolve(__dirname, "../../.env");

const result = dotenv.config({ path: ENV_FILE_PATH });

if (result.error) {
  console.warn(`[env] Could not load ${ENV_FILE_PATH}:`, result.error.message);
} else if (result.parsed) {
  const count = Object.keys(result.parsed).length;
  console.log(`[env] Loaded ${count} variables from ${ENV_FILE_PATH}`);
}

export default result;
