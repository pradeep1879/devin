import { randomUUID } from "node:crypto";
import { Worker } from "bullmq";

import { createWorkerRedisConnection } from "../infra/redis/worker.connection.ts";
import { processExecutionJob } from "./execution-processor.ts";

export async function startExecutionWorker() {
  const connection = await createWorkerRedisConnection();
  const workerId = randomUUID();

  // Use the same Redis server with a separate connection for stream writes.
  const streamRedis = connection.duplicate({
    lazyConnect: true,
    connectTimeout: 2_000,
    commandTimeout: 2_000,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    autoResendUnfulfilledCommands: false,
  });

  let worker: Worker<unknown> | undefined;

  try {
    await streamRedis.connect().catch(() => {
      console.warn("Run stream Redis publisher is unavailable");
    });

    worker = new Worker<unknown>(
      "agent-execution",
      (job) => processExecutionJob(job, workerId, streamRedis),
      {
        connection,
        concurrency: 1,
        autorun: false,
      },
    );

    worker.on("error", (error) => {
      console.error("Execution worker error:", error.message);
    });

    worker.on("failed", (job, error) => {
      console.error("Execution job failed:", {
        jobId: job?.id,
        message: error.message,
      });
    });

    await worker.waitUntilReady();

    const runPromise = worker.run();

    void runPromise.catch((error: unknown) => {
      console.error("Execution worker loop stopped:", error);
    });

    return { worker, connection, streamRedis, workerId, runPromise };
  } catch (error) {
    try {
      await worker?.close(true);
    } catch (cleanupError) {
      console.error("Failed to close execution worker after startup error:", cleanupError);
    } finally {
      streamRedis.disconnect();
      connection.disconnect();
    }

    throw error;
  }
}

export async function stopExecutionWorker(
  runtime: Awaited<ReturnType<typeof startExecutionWorker>>,
): Promise<void> {
  const { worker, connection, streamRedis, runPromise } = runtime;

  try {
    // Keep both Redis connections open until the active job finishes.
    await worker.close();
    await runPromise;
  } finally {
    streamRedis.disconnect();
    connection.disconnect();
  }
}