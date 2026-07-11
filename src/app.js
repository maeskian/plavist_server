import "./config/loadEnv.js";

import express from "express";
import cors from "cors";
import morgan from "morgan";
import appRoutes from "./routes/index.js";

const corsOrigins = [
  "http://localhost:3000",
  "http://localhost:3001",
  "https://www.plavist.com",
  "https://plavist.com",
  "http://plavist.com",
];

if (process.env.FRONTEND_URL) {
  corsOrigins.push(process.env.FRONTEND_URL.replace(/\/$/, ""));
}

const CorsOptions = {
  origin: corsOrigins,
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

if (process.env.NODE_ENV !== "production") {
  app.use(morgan("dev"));
}

app.get("/", (req, res) => {
  res.send("Hello! I am Plavist Server");
});

app.get("/api/health/storage", async (req, res) => {
  const { getS3ConfigStatus } = await import("./config/s3.config.js");
  res.json({ success: true, data: getS3ConfigStatus() });
});

app.get("/api/health/redis", async (req, res) => {
  try {
    const { redisConnection } = await import("./config/Connection.js");
    const started = Date.now();
    const pong = await redisConnection.ping();
    res.json({
      success: true,
      data: {
        pong,
        latencyMs: Date.now() - started,
        host: process.env.REDIS_HOST || null,
        mode: process.env.REDIS_URL ? "url" : "host",
      },
    });
  } catch (error) {
    res.status(503).json({
      success: false,
      message: "Redis health check failed",
      error: error?.message || String(error),
    });
  }
});

app.get("/api/health/vertex", async (req, res) => {
  try {
    const {
      VERTEX_PROJECT,
      VERTEX_LOCATION,
      VERTEX_FAST_MODEL,
      VERTEX_TEXT_MODEL,
      VERTEX_ANALYSIS_MODEL,
      VERTEX_TTS_MODEL,
      geminiGenerateJson,
    } = await import("./services/vertexGemini.service.js");
    const { INTERVIEW_POLISH_SPOKEN, INTERVIEW_LLM_SCORING } =
      await import("./config/vertexModels.config.js");

    const started = Date.now();
    // gemini-2.5 uses thinking tokens — keep budget high enough for a tiny JSON reply
    const ping = await geminiGenerateJson({
      model: VERTEX_FAST_MODEL,
      userPrompt: 'Reply with only this JSON object and nothing else: {"ok":true}',
      maxOutputTokens: 256,
      temperature: 0,
    });
    const latencyMs = Date.now() - started;

    res.json({
      success: true,
      data: {
        project: VERTEX_PROJECT,
        location: VERTEX_LOCATION,
        models: {
          fast: VERTEX_FAST_MODEL,
          text: VERTEX_TEXT_MODEL,
          analysis: VERTEX_ANALYSIS_MODEL,
          tts: VERTEX_TTS_MODEL,
        },
        interview: {
          polishSpoken: INTERVIEW_POLISH_SPOKEN,
          llmScoring: INTERVIEW_LLM_SCORING,
        },
        ping,
        latencyMs,
      },
    });
  } catch (error) {
    res.status(503).json({
      success: false,
      message: "Vertex AI health check failed",
      error: error?.message || String(error),
    });
  }
});

//main routes of the application are in app routes
app.use("/api", appRoutes);

export default app;
