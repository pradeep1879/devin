import Redis from "ioredis";
import { env } from "../../config/env";
import { ApiError } from "../../shared/errors/application-error";

export async function createQueueRedisConnection(
  redisUrl: string | undefined = env.redisUrl
) {
  const url = redisUrl?.trim()

  if(!url){
    throw new ApiError(400, "QUEUE_REDIS_URL is required")
  }

  let parsedUrl: URL;

  try {
    parsedUrl  = new URL(url)
  } catch (error) {
    throw new ApiError(403, "QUEUE_REDIS_URL must a valid Redis connection URL")
  }

  if(!["redis:", "rediss:"].includes(parsedUrl.protocol)) {
    throw new ApiError(403, "QUEUE_REDIS_URL must use redis:// or rediss://")
  }

  const connection = new Redis(url, {
    lazyConnect: true,
    connectTimeout: 10_000,
    commandTimeout: 5_000,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    retryStrategy: (attempt) => Math.min(attempt * 250, 3_000)
  });

  connection.on("error", (error: Error) => {
    console.error("Queue Redis connection error:", error)
  })

  try {
    await connection.connect();
    return connection;
  } catch (error) {
    connection.disconnect();
    throw error
  }
}