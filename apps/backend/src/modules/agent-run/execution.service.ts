import { z } from "zod";

import { ApiError } from "../../shared/errors/application-error";
import { prisma } from "../../infra/database/client";
import { resolveExecutionStartRevision } from "../runs/run.policy.ts";
import { saveAgentCheckpoint } from "./execution-checkpoint.service.ts";
import { claimAgentExecutionSchema, completeAgentExecutionSchema,
   EXECUTION_LEASE_MS, executionFailureMessages, failAgentExecutionSchema, 
   renewExecutionLeaseSchema } from "./execution.validation";


const completionWorkspaceStartSchema = z.object({
  commitSha: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/),
  revisionId: z.uuid().nullable(),
});



export async function claimAgentExecution(input: {
  executionId: string;
  workerId: string;
}) {
  const parsed = claimAgentExecutionSchema.safeParse(input);

  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid execution claim");
  }

  const { executionId, workerId } = parsed.data;

  // save the claim, statuses, and event together so they stay in sync.
  return prisma.$transaction(async (tx) => {
    // bullMQ gives us an execution ID. Find its chat and take the same
    // lock that createRunForMessage uses.
    const [conversation] = await tx.$queryRaw<Array<{ id: string; activeRunId: string | null }>>`
      SELECT c."id", c."activeRunId"
      FROM "Conversation" AS c
      INNER JOIN "AgentExecution" AS e ON e."conversationId" = c."id"
      WHERE e."id" = ${executionId}
      FOR UPDATE OF c
    `;

    if (!conversation) {
      throw new ApiError(404, "Execution not found");
    }

    // a delayed job can arrive after its conversation has finished the run.
    if (!conversation.activeRunId) {
      return { claimed: false as const, reason: "NOT_CLAIMABLE" as const };
    }

    // start the lease clock after waiting for the lock.
    const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`
      SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
    `;

    if (!clock) {
      throw new Error("Could not read the database clock");
    }

    const now = clock.now;
    const leaseExpiresAt = new Date(now.getTime() + EXECUTION_LEASE_MS);

    // update only if this job is still eligible. The ID matches at most one row.
    const [execution] = await tx.agentExecution.updateManyAndReturn({
      where: {
        id: executionId,
        runId: conversation.activeRunId, // skip jobs from an older run.
        parentExecutionId: null, // this first version claims the main agent.
        status: "QUEUED",
        run: { status: "QUEUED", cancelRequestedAt: null },
        task: { status: "READY", parentTaskId: null },
      },
      data: {
        status: "RUNNING",
        workerId,
        leaseToken: { increment: 1n }, // renew and finish will check this claim number.
        leaseExpiresAt,
        heartbeatAt: now,
        startedAt: now,
      },
      select: {
        id: true,
        runId: true,
        taskId: true,
        agentInstanceId: true,
        workspaceId: true,
        leaseToken: true,
        effectiveConfig: true,
      },
    });

    // a duplicate delivery can land here after another worker claimed it.
    if (!execution) {
      return { claimed: false as const, reason: "NOT_CLAIMABLE" as const };
    }

    const task = await tx.agentTask.update({
      where: { id: execution.taskId },
      data: { status: "RUNNING", startedAt: now },
      select: { id: true, title: true, instructions: true },
    });

    // the existing GET run API reads this status for the UI.
    await tx.agentRun.update({
      where: { id: execution.runId },
      data: { status: "RUNNING", startedAt: now },
    });

    // reserve the next event number so the UI can replay events in order.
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
        sequence: nextEventSequence - 1n, // the counter now points to the following event.
        sourceEventId: `execution.started:${execution.id}`,
        type: "execution.started",
        visibility: "USER",
        payload: { status: "RUNNING" },
      },
    });

    return {
      claimed: true as const,
      executionId: execution.id,
      conversationId: conversation.id,
      runId: execution.runId,
      workspaceId: execution.workspaceId, // the sandbox step will use this workspace.
      workerId,
      leaseToken: execution.leaseToken.toString(), // JSON needs a string for BigInt.
      leaseExpiresAt: leaseExpiresAt.toISOString(),
      task,
      effectiveConfig: execution.effectiveConfig, // tse the settings saved when the run was queued.
    };
  });
}


export async function renewExecutionLease(input: {  
  executionId: string;
  workerId: string;
  leaseToken: string;
}) {
  const parsed = renewExecutionLeaseSchema.safeParse(input);

  if (!parsed.success) {
    throw new ApiError(
      400,
      parsed.error.issues[0]?.message ?? "Invalid execution heartbeat",
    );
  }

  const { executionId, workerId, leaseToken } = parsed.data;
  const leaseLost = { renewed: false as const, reason: "LEASE_LOST" as const };

  return prisma.$transaction(async (tx) => {
    // take the locks in the same order as acquire and save.
    const [execution] = await tx.$queryRaw<Array<{ workspaceId: string | null; leaseExpiresAt: Date | null; }>>`
      SELECT "workspaceId", "leaseExpiresAt"
      FROM "AgentExecution"
      WHERE "id" = ${executionId}
        AND "status" = 'RUNNING'
        AND "workerId" = ${workerId}
        AND "leaseToken" = ${leaseToken}
      FOR UPDATE
    `;

    if (!execution?.leaseExpiresAt) {
      return leaseLost;
    }

    // the workspace lease exists only between acquire and release.
    const [workspaceLease] = execution.workspaceId
      ? await tx.$queryRaw<Array<{ id: string; writeLeaseExpiresAt: Date | null }>>`
          SELECT "id", "writeLeaseExpiresAt"
          FROM "Workspace"
          WHERE "id" = ${execution.workspaceId}
            AND "activeWriterExecutionId" = ${executionId}
          FOR UPDATE
        `
      : [];

    // count the time spent waiting for either lock.
    const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`
      SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
    `;

    if (!clock) {
      throw new Error("Could not read the database clock");
    }

    const now = clock.now;

    if (execution.leaseExpiresAt <= now) {
      return leaseLost;
    }

    // an expired workspace lease needs cleanup before another grant.
    if (
      workspaceLease &&
      (!workspaceLease.writeLeaseExpiresAt ||
        workspaceLease.writeLeaseExpiresAt <= now)
    ) {
      return leaseLost;
    }

    const leaseExpiresAt = new Date(now.getTime() + EXECUTION_LEASE_MS);

    await tx.agentExecution.update({
      where: { id: executionId },
      data: { heartbeatAt: now, leaseExpiresAt, updatedAt: now },
      select: { id: true },
    });

    if (workspaceLease) {
      // move the deadline and keep the token from acquire.
      await tx.workspace.update({
        where: { id: workspaceLease.id },
        data: { writeLeaseExpiresAt: leaseExpiresAt },
        select: { id: true },
      });
    }

    return {
      renewed: true as const,
      leaseExpiresAt: leaseExpiresAt.toISOString(),
    };
  });
}


export async function completeAgentExecution(input: {
  executionId: string;
  workerId: string;
  leaseToken: string;
  reply: string;
}) {
  const parsed = completeAgentExecutionSchema.safeParse(input);

  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid execution completion");
  }

  const { executionId, workerId, leaseToken, reply } = parsed.data;
  const leaseLost = { completed: false as const, reason: "LEASE_LOST" as const };

  return prisma.$transaction(async (tx) => {
    // use the same lock as message submission before clearing the active run.
    const [conversation] = await tx.$queryRaw<Array<{ id: string; activeRunId: string | null }>>`
      SELECT c."id", c."activeRunId"
      FROM "Conversation" AS c
      INNER JOIN "AgentExecution" AS e ON e."conversationId" = c."id"
      WHERE e."id" = ${executionId}
      FOR UPDATE OF c
    `;

    if (!conversation) {
      throw new ApiError(404, "Execution not found");
    }

    // lock the exact claim so renewal and completion update it one at a time.
    const [execution] = await tx.$queryRaw<Array<{
      runId: string;
      taskId: string;
      agentInstanceId: string;
      status: string;
      finalMessageId: string | null;
      workspaceId: string | null;
      startedAt: Date | null;
      workspaceStart: unknown;
    }>>`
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
    if (execution.status !== "RUNNING" || conversation.activeRunId !== execution.runId) {
      return leaseLost;
    }

    let workspaceStart: ReturnType<typeof resolveExecutionStartRevision> | null = null;

    if (execution.workspaceStart !== null) {
      const pinned = completionWorkspaceStartSchema.safeParse(execution.workspaceStart);
      if (!pinned.success || !execution.workspaceId || !execution.startedAt) {
        throw new ApiError(409, "Execution has no valid pinned Git workspace");
      }

      // lock the draft after the execution, in the same order as sandbox stop.
      await tx.$queryRaw`
        SELECT "id" FROM "Workspace" WHERE "id" = ${execution.workspaceId} FOR UPDATE
      `;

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

      if (!workspace) throw new ApiError(409, "Sandbox stop could not be confirmed");

      const draft = resolveExecutionStartRevision(workspace);

      // no changes keeps the pin. a new revision must come from this attempt.
      const unchanged =
        draft.revisionId === pinned.data.revisionId &&
        draft.commitSha === pinned.data.commitSha;
      const savedByExecution =
        workspace.currentRevision?.createdByExecutionId === executionId &&
        workspace.currentRevision.parentRevisionId === pinned.data.revisionId;

      if (!unchanged && !savedByExecution) {
        throw new ApiError(409, "The saved draft does not match this execution");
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

    // free this chat for the next turn and reserve its completion event number.
    const { nextEventSequence } = await tx.conversation.update({
      where: { id: conversation.id, activeRunId: execution.runId },
      data: {
        activeRunId: null,
        nextEventSequence: { increment: 1 },
      },
      select: { nextEventSequence: true },
    });

    await tx.runEvent.create({
      data: {
        conversationId: conversation.id,
        runId: execution.runId,
        agentInstanceId: execution.agentInstanceId,
        executionId,
        sequence: nextEventSequence - 1n,
        sourceEventId: `run.completed:${execution.runId}`,
        type: "run.completed",
        visibility: "USER",
        payload: { status: "COMPLETED", finalMessageId: message.id },
      },
    });

    return {
      completed: true as const,
      runId: execution.runId,
      finalMessageId: message.id,
      replayed: false,
    };
  });
}


export async function failAgentExecution(input: {
  executionId: string;
  workerId: string;
  leaseToken: string;
  errorCode: keyof typeof executionFailureMessages;
}) {
  const parsed = failAgentExecutionSchema.safeParse(input);

  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid execution failure");
  }

  const { executionId, workerId, leaseToken, errorCode } = parsed.data;
  const leaseLost = { failed: false as const, reason: "LEASE_LOST" as const };

  // the run API exposes this message, so use text safe to show in the UI.
  const errorMessage = executionFailureMessages[errorCode];

  return prisma.$transaction(async (tx) => {
    // take the conversation lock first, just like claim and completion.
    const [conversation] = await tx.$queryRaw<Array<{ id: string; activeRunId: string | null }>>`
      SELECT c."id", c."activeRunId"
      FROM "Conversation" AS c
      INNER JOIN "AgentExecution" AS e ON e."conversationId" = c."id"
      WHERE e."id" = ${executionId}
      FOR UPDATE OF c
    `;

    if (!conversation) {
      throw new ApiError(404, "Execution not found");
    }

    // match the exact worker claim and lock it against a heartbeat.
    const [execution] = await tx.$queryRaw<Array<{ runId: string; taskId: string; agentInstanceId: string; status: string; errorCode: string | null;}>>`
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

    // free the conversation for its next turn and number the event.
    const { nextEventSequence } = await tx.conversation.update({
      where: { id: conversation.id, activeRunId: execution.runId },
      data: {
        activeRunId: null,
        nextEventSequence: { increment: 1 },
      },
      select: { nextEventSequence: true },
    });

    await tx.runEvent.create({
      data: {
        conversationId: conversation.id,
        runId: execution.runId,
        agentInstanceId: execution.agentInstanceId,
        executionId,
        sequence: nextEventSequence - 1n,
        sourceEventId: `run.failed:${execution.runId}`,
        type: "run.failed",
        visibility: "USER",
        payload: { status: "FAILED", errorCode, errorMessage },
      },
    });

    return {
      failed: true as const,
      runId: execution.runId,
      errorCode,
      replayed: false,
    };
  });
}