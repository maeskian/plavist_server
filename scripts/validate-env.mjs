#!/usr/bin/env node
/**
 * Run BEFORE `docker compose up` on EC2 to catch bad .env without taking the API down.
 *
 *   node scripts/validate-env.mjs --docker
 */
import { existsSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envPath = path.join(root, ".env");
const dockerMode = process.argv.includes("--docker");

const loaded = dotenv.config({ path: envPath });
if (loaded.error) {
  if (dockerMode) {
    // docker compose injects env_file vars; /app/.env is not copied into the image
    console.warn(
      `[validate-env] No ${envPath} in container (using compose env_file variables)`,
    );
  } else {
    console.error(`[validate-env] Cannot read ${envPath}:`, loaded.error.message);
    process.exit(1);
  }
}

if (dockerMode) {
  process.env.NODE_ENV = "production";
}

const errors = [];
const warnings = [];

const requireVar = (name) => {
  const v = process.env[name]?.trim();
  if (!v) errors.push(`${name} is missing or empty`);
  return v;
};

requireVar("MONGODB_URI");
requireVar("JWT_SECRET");
requireVar("PORT");

const port = process.env.PORT?.trim();
if (port && port !== "8001") {
  warnings.push(
    `PORT=${port} but nginx/Docker expect 8001 — fix PORT or update nginx proxy_pass`,
  );
}

const keyId = process.env.RAZORPAY_KEY_ID?.trim() || "";
if (!keyId) {
  warnings.push("RAZORPAY_KEY_ID is not set (payments will fail)");
} else if (dockerMode) {
  if (keyId.startsWith("rzp_test_")) {
    errors.push(
      "RAZORPAY_KEY_ID is rzp_test_* but Docker runs NODE_ENV=production — use rzp_live_* on EC2",
    );
  } else if (!keyId.startsWith("rzp_live_")) {
    errors.push("RAZORPAY_KEY_ID must start with rzp_live_ on production EC2");
  }
  if (!process.env.RAZORPAY_KEY_SECRET?.trim()) {
    errors.push("RAZORPAY_KEY_SECRET is required on production");
  }
}

if (dockerMode) {
  const gcpKey = path.join(root, "gcp", "plavist-backend-runner-key.json");
  if (!existsSync(gcpKey)) {
    errors.push(
      `Missing ${gcpKey} — run deploy or scripts/ensure-gcp-key.sh before restart`,
    );
  }
}

const webhook = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || "";
if (webhook.startsWith('"') || webhook.startsWith("'")) {
  warnings.push(
    "RAZORPAY_WEBHOOK_SECRET has extra quotes in .env — remove surrounding quotes",
  );
}

if (warnings.length) {
  console.warn("[validate-env] Warnings:");
  warnings.forEach((w) => console.warn("  -", w));
}

if (errors.length) {
  console.error("[validate-env] FAILED — fix .env before restarting Docker:");
  errors.forEach((e) => console.error("  -", e));
  process.exit(1);
}

console.log(
  `[validate-env] OK (${dockerMode ? "production/docker" : "local"} mode, PORT=${port || "?"})`,
);
