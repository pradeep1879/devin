import type { Queue } from "bullmq";
import type Redis from "ioredis";

import { prisma } from "../infra/database/client";
import { createQueueRedisConnection } from "../infra/redis/queue.connection";
import {
  createAgentExecutionQueue,
  type AgentExecutionData,
} from "../infra/queues/agent-execution.queue";
import { runOutboxDispatcher } from "../background/outbox/outbox-dispatcher";

export type DispatcherRuntime = {
  connection: Redis;
  queue: Queue<AgentExecutionData>;
  abortController: AbortController;
  loopPromise: Promise<void>;
  shutdownPromise?: Promise<void>;
};

export async function startDispatcher(): Promise<DispatcherRuntime> {
  let connection: Redis | undefined;
  let queue: Queue<AgentExecutionData> | undefined;

  try {
    await prisma.$connect();

    connection = await createQueueRedisConnection();

    queue = createAgentExecutionQueue(connection);

    let readinessTimer: ReturnType<typeof setTimeout> | undefined;

    try {
      await Promise.race([
        queue.waitUntilReady(),

        new Promise<never>((_, reject) => {
          readinessTimer = setTimeout(() => {
            reject(
              new Error(
                "Agent execution queue was not ready within 10 seconds",
              ),
            );
          }, 10_000);
        }),
      ]);
    } finally {
      if (readinessTimer !== undefined) {
        clearTimeout(readinessTimer);
      }
    }

    const abortController = new AbortController();

    const loopPromise = runOutboxDispatcher({
      queue,
      signal: abortController.signal,
    });

    // Observe unexpected loop failures immediately.
    // The original promise remains available to the process entrypoint.
    void loopPromise.catch((error: unknown) => {
      abortController.abort();

      console.error(
        "Outbox dispatcher stopped unexpectedly:",
        error instanceof Error ? error.message : String(error),
      );
    });

    const runtime: DispatcherRuntime = {
      connection,
      queue,
      abortController,
      loopPromise,
    };

    console.info("Outbox dispatcher started");

    return runtime;
  } catch (error) {
    // Clean up resources created before startup failed.
    if (queue) {
      try {
        await queue.close();
      } catch (cleanupError) {
        console.error(
          "Failed to close queue after dispatcher startup failure:",
          cleanupError,
        );
      }
    }

    connection?.disconnect();

    try {
      await prisma.$disconnect();
    } catch (cleanupError) {
      console.error(
        "Failed to disconnect database after dispatcher startup failure:",
        cleanupError,
      );
    }

    throw error;
  }
}


export function shutdownDispatcher(
  runtime: DispatcherRuntime,
): Promise<void> {
  // Reuse an existing shutdown operation.
  if (runtime.shutdownPromise) {
    return runtime.shutdownPromise;
  }

  runtime.shutdownPromise = Promise.resolve().then(async () => {
    const errors: unknown[] = [];

    console.info("Stopping outbox dispatcher");

    // stop sleeping and prevent another batch from starting.
    runtime.abortController.abort();

    // let any batch already running finish before closing resources.
    try {
      await runtime.loopPromise;
    } catch (error) {
      errors.push(error);
    }

    try {
      await runtime.queue.close();
    } catch (error) {
      console.error("Failed to close dispatcher queue:", error);
      errors.push(error);
    }

    try {
      // ask Redis to close the connection gracefully.
      await runtime.connection.quit();
    } catch (error) {
      console.error(
        "Failed to close Redis gracefully; disconnecting:",
        error,
      );

      // stop reconnecting and close the local connection immediately.
      runtime.connection.disconnect();

      errors.push(error);
    }

    try {
      await prisma.$disconnect();
    } catch (error) {
      console.error("Failed to disconnect dispatcher database:", error);
      errors.push(error);
    }

    if (errors.length > 0) {
      throw new AggregateError(
        errors,
        "Outbox dispatcher stopped with errors",
      );
    }

    console.info("Outbox dispatcher stopped");
  });

  return runtime.shutdownPromise;
}


async function runDispatcherProcess(): Promise<void> {
  let runtime: DispatcherRuntime | undefined;
  let stopRequested = false;
  let shutdownTimer: ReturnType<typeof setTimeout> | undefined;

  const requestStop = () => {
    stopRequested = true;

    shutdownTimer ??= setTimeout(() => {
      console.error("Outbox dispatcher shutdown timed out");
      process.exit(1);
    }, 30_000);

    runtime?.abortController.abort();
  };

  process.on("SIGINT", requestStop);
  process.on("SIGTERM", requestStop);

  try {
    runtime = await startDispatcher();

    // A signal may have arrived while the connections were opening.
    if (stopRequested) {
      runtime.abortController.abort();
    }

    try {
      await runtime.loopPromise;
    } finally {
      requestStop();
      await shutdownDispatcher(runtime);
    }
  } finally {
    process.off("SIGINT", requestStop);
    process.off("SIGTERM", requestStop);

    if (shutdownTimer !== undefined) {
      clearTimeout(shutdownTimer);
    }
  }
}

if (import.meta.main) {
  try {
    await runDispatcherProcess();
  } catch (error) {
    console.error("Outbox dispatcher process failed", error);
    process.exitCode = 1;
  }
}