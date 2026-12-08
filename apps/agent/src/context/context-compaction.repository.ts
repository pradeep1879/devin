import { readCheckpointCursor } from "@repo/db/execution-checkpoint";
import { prisma } from "@repo/db";
import type { JSONType } from "zod";
import type { ExecutionLease } from "../execution/execution.service.ts";
import {
  databaseNow,
  lockExecutionConversation,
} from "../execution/execution-lock.repository.ts";

export async function persistCompaction(
  lease: ExecutionLease,
  signal: AbortSignal,
  checkpointId: string,
  state: Record<string, JSONType>,
) {
  await prisma.$transaction(async (tx) => {
    const conversation = await lockExecutionConversation(tx, lease.executionId);
    if (!conversation?.activeRunId)
      throw new Error("Compaction execution is no longer active");

    const [execution] = await tx.$queryRaw<Array<{ agentInstanceId: string; leaseExpiresAt: Date }>>`
      SELECT e."agentInstanceId", e."leaseExpiresAt"
      FROM "AgentExecution" e JOIN "AgentRun" r ON r."id" = e."runId"
      WHERE e."id" = ${lease.executionId} AND e."runId" = ${conversation.activeRunId}
        AND e."workerId" = ${lease.workerId} AND e."leaseToken" = ${BigInt(lease.leaseToken)}
        AND e."status" = 'RUNNING' AND r."status" = 'RUNNING' AND r."cancelRequestedAt" IS NULL
      FOR UPDATE OF e
    `;
    const now = await databaseNow(tx);
    if (!execution?.leaseExpiresAt || execution.leaseExpiresAt <= now) {
      throw new Error(
        "Execution lease expired before compaction could be saved",
      );
    }

    const cursor = await readCheckpointCursor(tx, lease.executionId);
    signal.throwIfAborted();
    const checkpoint = await tx.agentCheckpoint.create({
      data: {
        id: checkpointId,
        executionId: lease.executionId,
        agentInstanceId: execution.agentInstanceId,
        phase: "MODEL",
        ...cursor,
        state,
      },
      select: { id: true },
    });
    await tx.agentExecution.update({
      where: { id: lease.executionId },
      data: { latestCheckpointId: checkpoint.id, phase: "MODEL" },
    });
  });
}

export async function loadRunToolCallIds(executionId: string) {
  const rows = await prisma.$queryRaw<Array<{ callId: string | null }>>`
    SELECT m."content"->>'callId' AS "callId"
    FROM "AgentExecution" current_attempt
    JOIN "AgentExecution" previous_attempt ON previous_attempt."runId" = current_attempt."runId"
      AND previous_attempt."agentInstanceId" = current_attempt."agentInstanceId"
    JOIN "AgentMessage" m ON m."executionId" = previous_attempt."id"
    WHERE current_attempt."id" = ${executionId} AND m."kind" = 'TOOL_CALL'
  `;
  return rows.flatMap(({ callId }) => (callId ? [callId] : []));
}

export async function findSummaryCheckpoint(executionId: string) {
  const { runId, conversationId, agentInstanceId } =
    await prisma.agentExecution.findUniqueOrThrow({
      where: { id: executionId },
      select: { runId: true, conversationId: true, agentInstanceId: true },
    });

  const checkpoint = await prisma.agentCheckpoint.findFirst({
    where: {
      agentInstanceId,
      phase: "MODEL",
      execution: {
        conversationId,
        OR: [{ runId }, { run: { status: "COMPLETED" } }],
      },
      state: { path: ["kind"], equals: "context-compaction" },
    },
    orderBy: [{ lastMessageSequence: "desc" }, { createdAt: "desc" }],
    select: { state: true },
  });

  return checkpoint;
}
