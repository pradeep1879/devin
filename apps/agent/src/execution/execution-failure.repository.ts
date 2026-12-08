import { releaseConversationAndRecordOutcome } from "./run-event.repository.ts";
import { prisma } from "@repo/db";
import { lockExecutionConversation } from "./execution-lock.repository.ts";

export async function failExecution(input: {
  executionId: string;
  workerId: string;
  leaseToken: bigint;
  errorCode: string;
  errorMessage: string;
}) {
  const { executionId, workerId, leaseToken, errorCode, errorMessage } = input;
  const leaseLost = { failed: false as const, reason: "LEASE_LOST" as const };

  return prisma.$transaction(async (tx) => {
    // take the conversation lock first, just like claim and completion.
    const conversation = await lockExecutionConversation(tx, executionId);

    if (!conversation) {
      throw new Error("Execution not found");
    }

    // match the exact worker claim and lock it against a heartbeat.
    const [execution] = await tx.$queryRaw<
      Array<{
        runId: string;
        taskId: string;
        agentInstanceId: string;
        status: string;
        errorCode: string | null;
      }>
    >`
      SELECT "runId", "taskId", "agentInstanceId", "status", "errorCode"
      FROM "AgentExecution"
      WHERE "id" = ${executionId}
        AND "parentExecutionId" IS NULL
        AND "workerId" = ${workerId}
        AND "leaseToken" = ${leaseToken}
      FOR UPDATE
    `;

    if (!execution) {
      return leaseLost;
    }

    // A retry after a lost response returns the failure already saved.
    if (execution.status === "FAILED" && execution.errorCode) {
      return {
        failed: true as const,
        runId: execution.runId,
        errorCode: execution.errorCode,
        replayed: true,
      };
    }

    // An old worker must never clear a newer run.
    if (conversation.activeRunId !== execution.runId) {
      return leaseLost;
    }

    // check expiry after waiting for the locks.
    const [finished] = await tx.$queryRaw<Array<{ finishedAt: Date }>>`
      WITH failure AS (
        SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
      )
      UPDATE "AgentExecution" AS e
      SET
        "status" = 'FAILED',
        "phase" = 'FINALIZING',
        "finishedAt" = failure."now",
        "leaseExpiresAt" = NULL,
        "errorCode" = ${errorCode},
        "errorMessage" = ${errorMessage},
        "updatedAt" = failure."now"
      FROM failure, "AgentRun" AS r, "AgentTask" AS t
      WHERE e."id" = ${executionId}
        AND e."status" = 'RUNNING'
        AND e."leaseExpiresAt" > failure."now"
        AND r."id" = e."runId"
        AND r."status" = 'RUNNING'
        AND r."cancelRequestedAt" IS NULL
        AND t."id" = e."taskId"
        AND t."status" = 'RUNNING'
        AND t."parentTaskId" IS NULL
      RETURNING e."finishedAt"
    `;

    if (!finished) {
      return leaseLost;
    }

    await tx.agentTask.update({
      where: { id: execution.taskId, status: "RUNNING" },
      data: { status: "FAILED", finishedAt: finished.finishedAt },
    });

    // GET run can now show the final state and the user-facing error.
    await tx.agentRun.update({
      where: {
        id: execution.runId,
        status: "RUNNING",
        cancelRequestedAt: null,
      },
      data: {
        status: "FAILED",
        finishedAt: finished.finishedAt,
        errorCode,
        errorMessage,
      },
    });

    await releaseConversationAndRecordOutcome(tx, {
      conversationId: conversation.id,
      executionId,
      runId: execution.runId,
      agentInstanceId: execution.agentInstanceId,
      payload: { status: "FAILED", errorCode, errorMessage },
    });

    return {
      failed: true as const,
      runId: execution.runId,
      errorCode,
      replayed: false,
    };
  });
}
