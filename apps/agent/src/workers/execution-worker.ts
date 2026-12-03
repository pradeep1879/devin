import { randomUUID } from "node:crypto";
import { Worker } from "bullmq";

import { createWorkerRedisConnection } from "../infra/redis/worker.connection.ts";
import { processExecutionJob } from "./execution-processor.ts";

export async function startExecutionWorker() {
  const connection = await createWorkerRedisConnection();
  const workerId = randomUUID();
  let worker: Worker<unknown> | undefined;

  try {
    worker = new Worker<unknown>(
      "agent-execution",
      (job) => processExecutionJob(job, workerId),
      {
        connection,
        concurrency: 1, // keep the first end-to-end test to one job at a time.
        autorun: false, // attach the listeners before accepting jobs.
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

    // keep the loop promise so the process can monitor and shut it down.
    const runPromise = worker.run();

    void runPromise.catch((error: unknown) => {
      console.error("Execution worker loop stopped:", error);
    });

    return { worker, connection, workerId, runPromise };
  } catch (error) {
    // startup may have opened connections before it failed.
    try {
      await worker?.close(true);
    } catch (cleanupError) {
      console.error("Failed to close execution worker after startup error:", cleanupError);
    } finally {
      connection.disconnect();
    }

    throw error;
  }
}

export async function stopExecutionWorker(
  runtime: Awaited<ReturnType<typeof startExecutionWorker>>,
): Promise<void> {
  const { worker, connection, runPromise } = runtime;

  try {
    // let the active job finish while Redis is still connected.
    await worker.close();

    // wait for the loop we started in startExecutionWorker to settle.
    await runPromise;
  } finally {
    // release our Redis client even if the worker loop failed.
    connection.disconnect();
  }
}
