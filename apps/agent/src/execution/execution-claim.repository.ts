import { prisma } from "@repo/db";
import {
  databaseNow,
  lockExecutionConversation,
} from "./execution-lock.repository.ts";

import { EXECUTION_LEASE_MS } from "./execution-lease.repository.ts";

export async function claimExecution(input: {
  executionId: string;
  workerId: string;
}) {
  const { executionId, workerId } = input;

  return prisma.$transaction(async (tx) => {
    // use the same conversation lock as delegation and completion.
    const conversation = await lockExecutionConversation(tx, executionId);

    if (!conversation) throw new Error("Execution not found");
    if (!conversation.activeRunId) {
      return { claimed: false as const, reason: "NOT_CLAIMABLE" as const };
    }

    // the waiting parent still points at the child's original attempt.
    const [childContinuation] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT candidate."id"
      FROM "AgentExecution" candidate
      JOIN "AgentExecution" parent
        ON parent."id" = candidate."parentExecutionId" AND parent."runId" = candidate."runId"
      JOIN "AgentCheckpoint" checkpoint
        ON checkpoint."id" = parent."latestCheckpointId" AND checkpoint."executionId" = parent."id"
      JOIN "AgentExecution" original
        ON original."id" = checkpoint."state"->>'childExecutionId'
        AND original."parentExecutionId" = parent."id"
        AND original."taskId" = candidate."taskId"
        AND original."agentInstanceId" = candidate."agentInstanceId"
      JOIN "AgentCommunication" result
        ON result."id" = candidate."effectiveConfig"->>'delegationResultId'
        AND result."runId" = candidate."runId"
        AND result."recipientAgentId" = candidate."agentInstanceId"
        AND result."content"->>'resumeExecutionId' = candidate."id"
      WHERE candidate."id" = ${executionId}
        AND candidate."runId" = ${conversation.activeRunId}
        AND candidate."status" = 'QUEUED'
        AND candidate."attemptNumber" > original."attemptNumber"
        AND candidate."effectiveConfig"->>'resumeFromDelegationCheckpointId' IS NOT NULL
        AND parent."status" = 'WAITING'
        AND parent."phase" = 'WAITING_CHILDREN'
        AND parent."leaseExpiresAt" IS NULL
        AND checkpoint."phase" = 'WAITING_CHILDREN'
        AND result."type" = 'RESULT'
    `;

    const now = await databaseNow(tx);
    const leaseExpiresAt = new Date(now.getTime() + EXECUTION_LEASE_MS);

    const [execution] = await tx.agentExecution.updateManyAndReturn({
      where: {
        id: executionId,
        runId: conversation.activeRunId,
        status: "QUEUED",
        run: { cancelRequestedAt: null },
        task: { status: "READY" },
        OR: [
          {
            parentExecutionId: null,
            run: { status: "QUEUED" },
            task: { parentTaskId: null },
          },
          {
            // only the child named in the parent's saved checkpoint can start.
            workspaceId: null,
            run: { status: "WAITING", waitingReason: "CHILD_TASKS" },
            parentExecution: {
              is: {
                status: "WAITING",
                phase: "WAITING_CHILDREN",
                leaseExpiresAt: null,
                task: { status: "WAITING" },
                latestCheckpoint: {
                  is: {
                    phase: "WAITING_CHILDREN",
                    state: { path: ["childExecutionId"], equals: executionId },
                  },
                },
              },
            },
          },
          ...(childContinuation
            ? [
                {
                  workspaceId: null,
                  run: { status: "QUEUED" as const },
                  task: { parentTaskId: { not: null } },
                },
              ]
            : []),
        ],
      },
      data: {
        status: "RUNNING",
        workerId,
        leaseToken: { increment: 1n },
        leaseExpiresAt,
        heartbeatAt: now,
        startedAt: now,
      },
      select: {
        id: true,
        runId: true,
        taskId: true,
        agentInstanceId: true,
        parentExecutionId: true,
        leaseToken: true,
        effectiveConfig: true,
      },
    });

    if (!execution) {
      return { claimed: false as const, reason: "NOT_CLAIMABLE" as const };
    }

    await tx.agentTask.update({
      where: { id: execution.taskId },
      data: { status: "RUNNING", startedAt: now },
      select: { id: true },
    });

    // the run is active while the child works. the parent keeps waiting.
    await tx.agentRun.update({
      where: { id: execution.runId },
      data: {
        status: "RUNNING",
        waitingReason: null,
        ...(execution.parentExecutionId === null ? { startedAt: now } : {}),
      },
    });

    const { nextEventSequence } = await tx.conversation.update({
      where: { id: conversation.id },
      data: { nextEventSequence: { increment: 1 } },
      select: { nextEventSequence: true },
    });

    await tx.runEvent.create({
      data: {
        conversationId: conversation.id,
        runId: execution.runId,
        agentInstanceId: execution.agentInstanceId,
        executionId: execution.id,
        sequence: nextEventSequence - 1n,
        sourceEventId: `execution.started:${execution.id}`,
        type: "execution.started",
        visibility: "USER",
        payload: { status: "RUNNING" },
      },
    });

    return {
      claimed: true as const,
      runId: execution.runId,
      parentExecutionId: execution.parentExecutionId,
      leaseToken: execution.leaseToken.toString(),
      effectiveConfig: execution.effectiveConfig,
    };
  });
}
