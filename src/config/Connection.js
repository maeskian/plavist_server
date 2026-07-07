import Redis from "ioredis";

const redisConfig = process.env.REDIS_URL
  ? {
      // Upstash / any Redis URL (production)
      // REDIS_URL=rediss://default:<password>@<host>.upstash.io:6379
      lazyConnect: true,
      tls: process.env.REDIS_URL.startsWith("rediss") ? {} : undefined,
      maxRetriesPerRequest: null, // required by BullMQ
      connectTimeout: 5000,
      enableOfflineQueue: false,
      retryStrategy: (times) => (times > 5 ? null : Math.min(times * 500, 2000)),
    }
  : {
      // Local dev fallback
      host: process.env.REDIS_HOST || "localhost",
      port: parseInt(process.env.REDIS_PORT || "6379"),
      maxRetriesPerRequest: null,
      connectTimeout: 5000,
      enableOfflineQueue: false,
      retryStrategy: (times) => (times > 5 ? null : Math.min(times * 500, 2000)),
    };

export const redisConnection = process.env.REDIS_URL
  ? new Redis(process.env.REDIS_URL, redisConfig)
  : new Redis(redisConfig);

redisConnection.on("connect", () => console.log("[Redis] Connected"));
redisConnection.on("error", (err) => console.error("[Redis] Error:", err.message));
