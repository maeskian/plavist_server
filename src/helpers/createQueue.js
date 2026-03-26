import { Queue } from "bullmq";

const REDIS_URL = process.env.REDIS_URL;
const isRedisAvailable = !!REDIS_URL || process.env.NODE_ENV !== "production";

function getConnection() {
  if (REDIS_URL) {
    return REDIS_URL;
  }
  // Local development fallback
  return { host: "127.0.0.1", port: 6379 };
}

/**
 * Creates a BullMQ Queue that gracefully degrades when Redis is unavailable.
 * On Vercel (no Redis), queue.add() will be a no-op.
 */
export function createQueue(name) {
  if (!isRedisAvailable) {
    // Return a stub that silently skips queue operations in production without Redis
    return {
      add: async () => {
        console.log(
          `[Queue] Skipping "${name}" — no Redis connection configured`,
        );
        return null;
      },
    };
  }

  try {
    return new Queue(name, { connection: getConnection() });
  } catch {
    return {
      add: async () => {
        console.log(`[Queue] Skipping "${name}" — Redis connection failed`);
        return null;
      },
    };
  }
}
