import "dotenv/config"
import Redis from "ioredis";


export async function createWorkerRedisConnection(
  redisUrl = process.env.QUEUE_REDIS_URL
): Promise<Redis>{
  const url = redisUrl?.trim();
  console.log("QUEUE_REDIS_URL set:", Boolean(process.env.QUEUE_REDIS_URL?.trim()));
  if(!url){
    throw new Error("QUEUE_REDIS_URL is required for the agent worker");
  }

  let parsedUrl: URL;

  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error("QUEUE_REDIS_URL must be a valid Redis URL");
  }

  if( !["redis:", "rediss:"].includes(parsedUrl.protocol) || !parsedUrl.hostname){
    throw new Error("QUEUE_REDIS_URL must use redis:// or rediss:// and include a host");
  }

  const connection = new Redis(parsedUrl.toString(), {
    lazyConnect: true,
    connectTimeout: 10_000,
    maxRetriesPerRequest: null, // bullmq needs this for a worker that waits for jobs.
    retryStrategy: (attempt) => Math.min(attempt * 250, 3_000)
  })

   connection.on("error", (error: Error) => {
    console.error("Agent worker Redis connection error:", error.message);
  });

  try {
    await connection.connect();
    return connection;
  } catch (error) {
    connection.disconnect();
    throw error;
  }
}