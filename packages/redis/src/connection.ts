import { Redis } from "ioredis";

export function createRedisConnection(
  role: "producer" | "worker"
) {
  const url = process.env.REDIS_URL?.trim();

  if(!url) {
    throw new Error("REDIS_URL is required");
  }

  const options = role === "worker" ? { maxRetriesPerRequest: null } : {
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        commandTimeout: 5_000,
      };

  const redis = new Redis(url, options);

  redis.on("error", (error: Error) => {
    const reason = "code" in error
      ? error.code
      : error.name;

    console.error(`[Redis ${role}]`, reason);
  });

  return redis;
}

