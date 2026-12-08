import { releaseConversationAndRecordOutcome } from "./run-event.repository.ts";
import { prisma } from "@repo/db";
import { resolveExecutionStartRevision } from "@repo/db/workspace-start";
import { workspaceStartSchema } from "@repo/db/execution-contracts";
import { saveAgentCheckpoint } from "@repo/db/execution-checkpoint";
import {
  lockExecutionConversation,
  lockWorkspace,
} from "./execution-lock.repository.ts";

export async function completeExecution(input: {
  executionId: string;
  workerId: string;
  leaseToken: bigint;
  reply: string;
}) {
  const { executionId, workerId, leaseToken, reply } = input;
  const leaseLost = {
    completed: false as const,
    reason: "LEASE_LOST" as const,
  };

  return prisma.$transaction(async (tx) => {
    // use the same lock as message submission before clearing the active run.
    const conversation = await lockExecutionConversation(tx, executionId);

    if (!conversation) {
      throw new Error("Execution not found");
    }

    // lock the exact claim so renewal and completion update it one at a time.
    const [execution] = await tx.$queryRaw<
      Array<{
        runId: string;
        taskId: string;
        agentInstanceId: string;
        status: string;
        finalMessageId: string | null;
        workspaceId: string | null;
        startedAt: Date | null;
        workspaceStart: unknown;
      }>
    >`
      SELECT
        e."runId", e."taskId", e."agentInstanceId", e."status",
        r."finalMessageId", e."workspaceId", e."startedAt",
        e."effectiveConfig" -> 'workspaceStart' AS "workspaceStart"
      FROM "AgentExecution" AS e
      INNER JOIN "AgentRun" AS r ON r."id" = e."runId"
      WHERE e."id" = ${executionId}
        AND e."parentExecutionId" IS NULL
        AND e."workerId" = ${workerId}
        AND e."leaseToken" = ${leaseToken}
      FOR UPDATE OF e
    `;

    if (!execution) {
      return leaseLost;
    }

    // a retry after a lost HTTP response gets the original reply ID.
    if (execution.status === "COMPLETED" && execution.finalMessageId) {
      return {
        completed: true as const,
        runId: execution.runId,
        finalMessageId: execution.finalMessageId,
        replayed: true,
      };
    }

    // protect a newer run from an old worker's completion request.
    if (
      execution.status !== "RUNNING" ||
      conversation.activeRunId !== execution.runId
    ) {
      return leaseLost;
    }

    let workspaceStart: ReturnType<
      typeof resolveExecutionStartRevision
    > | null = null;

    if (execution.workspaceStart !== null) {
      const pinned = workspaceStartSchema.safeParse(execution.workspaceStart);
      if (!pinned.success || !execution.workspaceId || !execution.startedAt) {
        throw new Error("Execution has no valid pinned Git workspace");
      }

      // lock the draft after the execution, in the same order as sandbox stop.
      await lockWorkspace(tx, execution.workspaceId);

      const workspace = await tx.workspace.findFirst({
        where: {
          id: execution.workspaceId,
          conversationId: conversation.id,
          status: "READY",
          activeWriterExecutionId: null,
          sandboxSessions: {
            some: {
              providerId: "E2B",
              status: "STOPPED",
              stoppedAt: { gte: execution.startedAt },
              restoredRevisionId: pinned.data.revisionId,
            },
            none: { status: { in: ["CREATING", "RUNNING", "PAUSED"] } },
          },
        },
        select: {
          id: true,
          baseCommitSha: true,
          currentRevisionId: true,
          currentRevision: {
            select: {
              workspaceId: true,
              commitSha: true,
              createdByExecutionId: true,
              parentRevisionId: true,
            },
          },
        },
      });

      if (!workspace) throw new Error("Sandbox stop could not be confirmed");

      const draft = resolveExecutionStartRevision(workspace);

      // no changes keeps the pin. a new revision must come from this attempt.
      const unchanged =
        draft.revisionId === pinned.data.revisionId &&
        draft.commitSha === pinned.data.commitSha;
      const savedByExecution =
        workspace.currentRevision?.createdByExecutionId === executionId &&
        workspace.currentRevision.parentRevisionId === pinned.data.revisionId;

      if (!unchanged && !savedByExecution) {
        throw new Error("The saved draft does not match this execution");
      }

      workspaceStart = draft;
    }

    // check expiry after the locks are held, just like lease renewal.
    const [finished] = await tx.$queryRaw<Array<{ finishedAt: Date }>>`
      WITH completion AS (
        SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
      )
      UPDATE "AgentExecution" AS e
      SET
        "status" = 'COMPLETED',
        "phase" = 'FINALIZING',
        "finishedAt" = completion."now",
        "leaseExpiresAt" = NULL,
        "updatedAt" = completion."now"
      FROM completion, "AgentRun" AS r, "AgentTask" AS t
      WHERE e."id" = ${executionId}
        AND e."status" = 'RUNNING'
        AND e."leaseExpiresAt" > completion."now"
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

    // save the reply where the existing conversation messages API can read it.
    const message = await tx.chatMessage.create({
      data: {
        conversationId: conversation.id,
        runId: execution.runId,
        role: "ASSISTANT",
        status: "COMPLETED",
        content: { type: "text", text: reply },
      },
      select: { id: true },
    });

    // tie the final message and saved draft to the last private message.
    await saveAgentCheckpoint(tx, {
      executionId,
      agentInstanceId: execution.agentInstanceId,
      phase: "FINALIZING",
      workspaceStart,
      state: { finalMessageId: message.id },
    });

    await tx.agentTask.update({
      where: { id: execution.taskId, status: "RUNNING" },
      data: { status: "COMPLETED", finishedAt: finished.finishedAt },
    });

    await tx.agentRun.update({
      where: {
        id: execution.runId,
        status: "RUNNING",
        cancelRequestedAt: null,
      },
      data: {
        status: "COMPLETED",
        finishedAt: finished.finishedAt,
        finalMessageId: message.id,
      },
    });

    await releaseConversationAndRecordOutcome(tx, {
      conversationId: conversation.id,
      executionId,
      runId: execution.runId,
      agentInstanceId: execution.agentInstanceId,
      payload: { status: "COMPLETED", finalMessageId: message.id },
    });

    return {
      completed: true as const,
      runId: execution.runId,
      finalMessageId: message.id,
      replayed: false,
    };
  });
}
