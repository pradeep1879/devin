 import { z } from "zod";

import { prisma } from "../infra/database/client.ts";
import { ApiError } from "../shared/errors/application-error.ts";
import { setTimeout as sleep } from "node:timers/promises";



const RECOVERY_BATCH_SIZE = 10;
const RECOVERY_POLL_MS = 5_000;


export async function recoverInterruptedExecution(executionId: string) {
  const parsed = z.uuid().safeParse(executionId);
  if (!parsed.success) throw new ApiError(400, "Invalid execution ID");

  const skipped = { status: "skipped" as const };

  return prisma.$transaction(async (tx) => {
    // use the same conversation lock as claim, approval, and completion.
    const [conversation] = await tx.$queryRaw<
      Array<{ id: string; activeRunId: string | null }>
    >`
      SELECT c."id", c."activeRunId"
      FROM "Conversation" AS c
      JOIN "AgentExecution" AS e ON e."conversationId" = c."id"
      WHERE e."id" = ${executionId}
      FOR UPDATE OF c
    `;

    if (!conversation?.activeRunId) return skipped;

    const [execution] = await tx.$queryRaw<Array<{
      runId: string;
      taskId: string;
      agentInstanceId: string;
      workspaceId: string | null;
      leaseExpiresAt: Date | null;
      latestCheckpointId: string | null;
    }>>`
      SELECT e."runId", e."taskId", e."agentInstanceId", e."workspaceId",
             e."leaseExpiresAt", e."latestCheckpointId"
      FROM "AgentExecution" AS e
      JOIN "AgentRun" AS r ON r."id" = e."runId"
      JOIN "AgentTask" AS t ON t."id" = e."taskId"
      WHERE e."id" = ${executionId}
        AND e."runId" = ${conversation.activeRunId}
        AND e."parentExecutionId" IS NULL
        AND e."status" = 'RUNNING'
        AND r."status" = 'RUNNING'
        AND r."cancelRequestedAt" IS NULL
        AND t."status" = 'RUNNING'
      FOR UPDATE OF e
    `;

    if (!execution?.leaseExpiresAt) return skipped;

    // recheck after locking the execution so we don't race a heartbeat.
    const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`
      SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
    `;
    if (!clock) throw new Error("Could not read the database clock");
    if (execution.leaseExpiresAt > clock.now) return skipped;

    const { runId, taskId, agentInstanceId, workspaceId, latestCheckpointId } =
      execution;

    if (workspaceId) {
      await tx.$queryRaw`
        SELECT "id" FROM "Workspace" WHERE "id" = ${workspaceId} FOR UPDATE
      `;

      // a failed or still-live session needs provider cleanup first.
      const workspace = await tx.workspace.findFirst({
        where: {
          id: workspaceId,
          conversationId: conversation.id,
          OR: [
            { activeWriterExecutionId: null },
            { activeWriterExecutionId: executionId },
          ],
          sandboxSessions: {
            none: { status: { notIn: ["STOPPED", "EXPIRED"] } },
          },
        },
        select: { activeWriterExecutionId: true },
      });

      if (!workspace) {
        return { status: "cleanup_required" as const, executionId, workspaceId };
      }

      if (workspace.activeWriterExecutionId === executionId) {
        // release this attempt's writer slot once its sandbox is gone.
        await tx.workspace.update({
          where: { id: workspaceId, activeWriterExecutionId: executionId },
          data: { activeWriterExecutionId: null, writeLeaseExpiresAt: null },
        });
      }
    }

    const errorCode = "EXECUTION_INTERRUPTED";
    const errorMessage = "The worker stopped responding. The last saved draft is preserved.";

    // the current checkpoint types can't prove a command is safe to replay.
    await tx.agentExecution.update({
      where: { id: executionId },
      data: {
        status: "INTERRUPTED",
        phase: "FINALIZING",
        leaseExpiresAt: null,
        finishedAt: clock.now,
        errorCode,
        errorMessage,
      },
    });

    await tx.agentTask.update({
      where: { id: taskId, status: "RUNNING" },
      data: { status: "FAILED", finishedAt: clock.now },
    });

    await tx.agentRun.update({
      where: { id: runId, status: "RUNNING" },
      data: {
        status: "FAILED",
        waitingReason: null,
        finishedAt: clock.now,
        errorCode,
        errorMessage,
      },
    });

    const { nextEventSequence } = await tx.conversation.update({
      where: { id: conversation.id, activeRunId: runId },
      data: { activeRunId: null, nextEventSequence: { increment: 1 } },
      select: { nextEventSequence: true },
    });

    await tx.runEvent.create({
      data: {
        conversationId: conversation.id,
        runId,
        agentInstanceId,
        executionId,
        sequence: nextEventSequence - 1n,
        sourceEventId: `run.failed:${runId}`,
        type: "run.failed",
        visibility: "USER",
        payload: { status: "FAILED", errorCode, errorMessage },
      },
    });

    return {
      status: "interrupted" as const,
      executionId,
      runId,
      latestCheckpointId,
    };
  });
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
      let cutoff = cursor?.cutoff;

      if (!cutoff) {
        const [clock] = await prisma.$queryRaw<Array<{ now: Date }>>`
          SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
        `;
        if (!clock) throw new Error("Could not read the database clock");
        cutoff = clock.now;
      }

      const batch = await prisma.agentExecution.findMany({
        where: {
          status: "RUNNING",
          parentExecutionId: null,
          leaseExpiresAt: { lte: cutoff },
          run: {
            status: "RUNNING",
            cancelRequestedAt: null,
            activeInConversation: { isNot: null },
          },
          task: { status: "RUNNING" },
          ...(cursor && {
            OR: [
              { leaseExpiresAt: { gt: cursor.leaseExpiresAt } },
              { leaseExpiresAt: cursor.leaseExpiresAt, id: { gt: cursor.id } },
            ],
          }),
        },
        orderBy: [{ leaseExpiresAt: "asc" }, { id: "asc" }],
        take: RECOVERY_BATCH_SIZE,
        select: { id: true, leaseExpiresAt: true },
      });

      // move past blocked candidates so newer ones still get checked.
      const last = batch.at(-1);
      scan.cursor = batch.length === RECOVERY_BATCH_SIZE && last?.leaseExpiresAt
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