import { releaseConversationAndRecordOutcome } from "./run-event.repository.ts";
import { prisma } from "@repo/db";
import {
  databaseNow,
  lockExecutionConversation,
  lockWorkspace,
} from "./execution-lock.repository.ts";

const RECOVERY_BATCH_SIZE = 10;

export function findExecutionForRecovery(executionId: string) {
  return prisma.agentExecution.findUnique({
    where: { id: executionId },
    select: { parentExecutionId: true },
  });
}

export function interruptExpiredExecution(executionId: string) {
  const skipped = { status: "skipped" as const };
  return prisma.$transaction(async (tx) => {
    // use the same conversation lock as claim, approval, and completion.
    const conversation = await lockExecutionConversation(tx, executionId);

    if (!conversation?.activeRunId) return skipped;

    const [execution] = await tx.$queryRaw<
      Array<{
        runId: string;
        taskId: string;
        agentInstanceId: string;
        workspaceId: string | null;
        leaseExpiresAt: Date | null;
        latestCheckpointId: string | null;
      }>
    >`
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
    const now = await databaseNow(tx);
    if (execution.leaseExpiresAt > now) return skipped;

    const { runId, taskId, agentInstanceId, workspaceId, latestCheckpointId } =
      execution;

    if (workspaceId) {
      await lockWorkspace(tx, workspaceId);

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
        return {
          status: "cleanup_required" as const,
          executionId,
          workspaceId,
        };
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
    const errorMessage =
      "The worker stopped responding. The last saved draft is preserved.";

    // the current checkpoint types can't prove a command is safe to replay.
    await tx.agentExecution.update({
      where: { id: executionId },
      data: {
        status: "INTERRUPTED",
        phase: "FINALIZING",
        leaseExpiresAt: null,
        finishedAt: now,
        errorCode,
        errorMessage,
      },
    });

    await tx.agentTask.update({
      where: { id: taskId, status: "RUNNING" },
      data: { status: "FAILED", finishedAt: now },
    });

    await tx.agentRun.update({
      where: { id: runId, status: "RUNNING" },
      data: {
        status: "FAILED",
        waitingReason: null,
        finishedAt: now,
        errorCode,
        errorMessage,
      },
    });

    await releaseConversationAndRecordOutcome(tx, {
      conversationId: conversation.id,
      executionId,
      runId,
      agentInstanceId,
      payload: { status: "FAILED", errorCode, errorMessage },
    });

    return {
      status: "interrupted" as const,
      executionId,
      runId,
      latestCheckpointId,
    };
  });
}

export function findExpiredExecutions(
  cutoff: Date,
  cursor: { id: string; leaseExpiresAt: Date } | null,
) {
  return prisma.agentExecution.findMany({
    where: {
      status: "RUNNING",
      OR: [{ parentExecutionId: null }, { workspaceId: null }],
      leaseExpiresAt: { lte: cutoff },
      run: {
        status: "RUNNING",
        cancelRequestedAt: null,
        activeInConversation: { isNot: null },
      },
      task: { status: "RUNNING" },
      ...(cursor && {
        AND: {
          OR: [
            { leaseExpiresAt: { gt: cursor.leaseExpiresAt } },
            { leaseExpiresAt: cursor.leaseExpiresAt, id: { gt: cursor.id } },
          ],
        },
      }),
    },
    orderBy: [{ leaseExpiresAt: "asc" }, { id: "asc" }],
    take: RECOVERY_BATCH_SIZE,
    select: { id: true, leaseExpiresAt: true },
  });
}

export { RECOVERY_BATCH_SIZE };
