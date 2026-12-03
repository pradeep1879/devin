import {
  startExecutionWorker,
  stopExecutionWorker,
} from "./src/workers/execution-worker.ts";

async function runExecutionWorkerProcess(): Promise<void> {
  const { promise: stopRequested, resolve: notifyStop } =
    Promise.withResolvers<void>();

  let shutdownTimer: ReturnType<typeof setTimeout> | undefined;

  const requestStop = () => {
    // Give the current job up to 30 seconds to finish.
    shutdownTimer ??= setTimeout(() => {
      console.error("Execution worker shutdown timed out");
      process.exit(1);
    }, 30_000);

    notifyStop();
  };

  // Register first so we can remember a signal received during Redis startup.
  process.on("SIGINT", requestStop);
  process.on("SIGTERM", requestStop);

  try {
    const runtime = await startExecutionWorker();
    console.info("Execution worker started", { workerId: runtime.workerId });

    try {
      // Wake up when Ctrl+C arrives or when the worker loop ends.
      await Promise.race([stopRequested, runtime.runPromise]);
    } finally {
      requestStop();
      await stopExecutionWorker(runtime);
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
    await runExecutionWorkerProcess();
  } catch (error) {
    console.error("Execution worker process failed:", error);
    process.exitCode = 1;
  }
}