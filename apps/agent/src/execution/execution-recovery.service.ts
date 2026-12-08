import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { prisma } from "@repo/db";
import { finishChildExecution } from "../orchestration/child-execution.repository.ts";
import { databaseNow } from "./execution-lock.repository.ts";
import {
  findExecutionForRecovery,
  findExpiredExecutions,
  interruptExpiredExecution,
  RECOVERY_BATCH_SIZE,
} from "./execution-recovery.repository.ts";

const RECOVERY_POLL_MS = 5_000;

export async function recoverInterruptedExecution(executionId: string) {
  const parsed = z.uuid().safeParse(executionId);
  if (!parsed.success) throw new Error("Invalid execution ID");

  const skipped = { status: "skipped" as const };

  const candidate = await findExecutionForRecovery(executionId);
  if (!candidate) return skipped;

  if (candidate.parentExecutionId !== null) {
    const result = await finishChildExecution({
      executionId,
      recoverExpiredLease: true,
    });
    return "resumeExecutionId" in result
      ? {
          status: "child_recovered" as const,
          resumeExecutionId: result.resumeExecutionId,
        }
      : skipped;
  }

  return interruptExpiredExecution(executionId);
}

export async function runExecutionMaintenance(input: {
  signal: AbortSignal;
  cleanupExpiredSandbox: (request: {
    executionId: string;
    workspaceId: string;
    signal: AbortSignal;
  }) => Promise<boolean>;
}): Promise<void> {
  const { signal, cleanupExpiredSandbox } = input;

  const scan: {
    cursor: { id: string; leaseExpiresAt: Date; cutoff: Date } | null;
  } = { cursor: null };

  while (!signal.aborted) {
    try {
      // keep one database cutoff until this pass reaches the end.
      const cursor = scan.cursor;
      const cutoff = cursor?.cutoff ?? (await databaseNow(prisma));
      const batch = await findExpiredExecutions(cutoff, cursor);

      // move past blocked candidates so newer ones still get checked.
      const last = batch.at(-1);
      scan.cursor =
        batch.length === RECOVERY_BATCH_SIZE && last?.leaseExpiresAt
          ? { id: last.id, leaseExpiresAt: last.leaseExpiresAt, cutoff }
          : null;

      for (const { id } of batch) {
        if (signal.aborted) break;

        try {
          const result = await recoverInterruptedExecution(id);

          if (result.status === "cleanup_required" && !signal.aborted) {
            const cleaned = await cleanupExpiredSandbox({
              executionId: result.executionId,
              workspaceId: result.workspaceId,
              signal,
            });

            // recheck the row after cleanup before freeing the conversation.
            if (cleaned && !signal.aborted) {
              await recoverInterruptedExecution(id);
            }
          }
        } catch (error) {
          if (signal.aborted) break;
          console.error("Execution recovery failed", {
            executionId: id,
            message: error instanceof Error ? error.message : "Unknown error",
          });
        }
      }
    } catch (error) {
      if (signal.aborted) break;
      console.error(
        "Execution maintenance scan failed",
        error instanceof Error ? error.message : "Unknown error",
      );
    }

    if (signal.aborted) break;

    try {
      await sleep(RECOVERY_POLL_MS, undefined, { signal });
    } catch (error) {
      if (signal.aborted) break;
      throw error;
    }
  }
}
