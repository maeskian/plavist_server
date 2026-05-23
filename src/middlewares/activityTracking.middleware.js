import UserActivity from "../models/UserActivity.js";

const TRACK_PREFIXES = [
  "/candidates",
  "/interview",
  "/application",
  "/jobs",
  "/auth/login",
  "/users/me",
  "/subscriptions",
  "/payments",
];

const shouldTrack = (path) => {
  if (path.startsWith("/health")) return false;
  return TRACK_PREFIXES.some((p) => path.startsWith(p));
};

export const logUserActivity = (req, res, next) => {
  if (!shouldTrack(req.path)) {
    return next();
  }

  const start = Date.now();
  const originalJson = res.json.bind(res);

  res.json = (body) => {
    const userId = req.user?.id || null;
    if (userId) {
      const statusCode = res.statusCode;
      UserActivity.create({
        userId,
        sessionId: req.headers["x-session-id"] || "",
        eventType: "api_call",
        path: req.originalUrl || req.path,
        method: req.method,
        statusCode,
        durationMs: Date.now() - start,
        metadata: {
          success: body?.success ?? statusCode < 400,
          message:
            typeof body?.message === "string"
              ? body.message.slice(0, 200)
              : undefined,
          error:
            statusCode >= 400 && body?.error
              ? String(body.error).slice(0, 200)
              : undefined,
        },
      }).catch((err) =>
        console.warn("[ActivityTracking] log failed:", err.message),
      );
    }
    return originalJson(body);
  };

  next();
};

export const recordPageView = async ({
  userId,
  path,
  sessionId = "",
  metadata = {},
}) => {
  if (!userId || !path) return;
  await UserActivity.create({
    userId,
    sessionId,
    eventType: "page_view",
    path,
    metadata,
  });
};

export const recordMilestone = async ({
  userId,
  milestone,
  metadata = {},
}) => {
  if (!userId || !milestone) return;
  await UserActivity.create({
    userId,
    eventType: "milestone",
    path: milestone,
    metadata: { milestone, ...metadata },
  });
};
