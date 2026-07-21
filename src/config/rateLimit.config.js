// Express rate limiter for sensitive endpoints (50 requests per 15 minutes).
import rateLimit from "express-rate-limit";

export const strictLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  message: "Too many requests to this endpoint, please try again later.",
  standardHeaders: true,
  legacyHeaders: false,
});
