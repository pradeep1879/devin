import { runExecutionMaintenance } from "../background/execution-reconciler.ts";
import { cleanupExpiredSandbox } from "../background/resource-cleanup.ts";
import { prisma } from "../infra/database/client.ts";

const SHUTDOWN_TIMEOUT_MS = 30_000;

async function runMaintenanceProcess(): Promise<void> {
  const controller = new AbortController();
  let shutdownTimer: ReturnType<typeof setTimeout> | undefined;

  const requestStop = () => {
    if (controller.signal.aborted) return;

    // give the loop and database time to finish shutting down.
    shutdownTimer = setTimeout(() => {
      console.error("Execution maintenance shutdown timed out");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);

    controller.abort();
  };

  process.on("SIGINT", requestStop);
  process.on("SIGTERM", requestStop);

  try {
    await prisma.$connect();
    if (controller.signal.aborted) return;

    console.info("Execution maintenance started");

    await runExecutionMaintenance({
      signal: controller.signal,
      cleanupExpiredSandbox,
    });
  } finally {
    requestStop();

    try {
      // the loop has returned, so its database work is done.
      await prisma.$disconnect();
    } catch (error) {
      console.error(
        "Execution maintenance could not disconnect from PostgreSQL",
        error instanceof Error ? error.message : "Unknown error",
      );
      process.exitCode = 1;
    } finally {
      process.off("SIGINT", requestStop);
      process.off("SIGTERM", requestStop);
      if (shutdownTimer !== undefined) clearTimeout(shutdownTimer);
    }
  }
}

if (import.meta.main) {
  try {
    await runMaintenanceProcess();
  } catch (error) {
    console.error(
      "Execution maintenance failed",
      error instanceof Error ? error.message : "Unknown error",
    );
    process.exitCode = 1;
  }
}