import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from "cors";
import morgan from "morgan";
import path from "path";
import { fileURLToPath } from "url";
import appRoutes from "./routes/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CorsOptions = {
  origin: [
    "https://plavist-client.vercel.app",
    "http://localhost:3000",
    "http://localhost:3001",
    "https://www.plavist.com",
    "https://plavist.com",
    "http://plavist.com"
  ],
  credentials: true,
};

import { razorpayWebhook } from "./modules/payments/Payments.controllers.js";

const app = express();
app.use(cors(CorsOptions));

// Razorpay webhook needs raw body for signature verification
app.post(
  "/api/payments/webhook/razorpay",
  express.raw({ type: "application/json" }),
  (req, res, next) => {
    req.rawBody = req.body?.toString?.() || "";
    try {
      req.body = req.rawBody ? JSON.parse(req.rawBody) : {};
    } catch {
      req.body = {};
    }
    next();
  },
  razorpayWebhook,
);

app.use(express.json());

if (process.env.NODE_ENV === "development") {
  app.use(morgan("dev"));
}

app.get("/", (req, res) => {
  res.send("Hello from plavist server");
});

app.get("/api/health/storage", async (req, res) => {
  const { getS3ConfigStatus } = await import("./config/s3.config.js");
  res.json({ success: true, data: getS3ConfigStatus() });
});

app.use("/api", appRoutes);

// Legacy local uploads (old records may still reference /uploads/...)
if (process.env.SERVE_LEGACY_UPLOADS === "true") {
  const uploadsPath =
    process.env.NODE_ENV === "production"
      ? "/tmp/uploads"
      : path.join(__dirname, "uploads");
  app.use("/uploads", express.static(uploadsPath));
}

app.use(express.static(path.join(__dirname, "../static")));

export default app;
