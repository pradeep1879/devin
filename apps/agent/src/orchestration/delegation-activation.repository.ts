import { readCheckpointCursor } from "@repo/db/execution-checkpoint";
import { prisma } from "@repo/db";
import { z } from "zod";

import {
  databaseNow,
  lockExecution,
  lockExecutionConversation,
  lockWorkspace,
} from "../execution/execution-lock.repository.ts";
import type { DelegationActivation } from "./delegation.service.ts";

export function queueChildExecution(
  job: DelegationActivation,
  requestHash: string,
) {
  return prisma.$transaction(async (tx) => {
    const conversation = await lockExecutionConversation(
      tx,
      job.parentExecutionId,
    );

    await lockExecution(tx, job.parentExecutionId);

    const parent = await tx.agentExecution.findFirstOrThrow({
      where: {
        id: job.parentExecutionId,
        workerId: job.workerId,
        leaseToken: job.leaseToken,
      },
      select: {
        runId: true,
        taskId: true,
        agentInstanceId: true,
        workspaceId: true,
        status: true,
        leaseExpiresAt: true,
        run: { select: { status: true, cancelRequestedAt: true } },
        task: { select: { status: true } },
      },
    });

    const existing = await tx.agentCheckpoint.findUnique({
      where: { id: job.checkpointId },
    });
    if (existing) {
      const state = z
        .object({
          kind: z.literal("delegation"),
          requestHash: z.string(),
        })
        .safeParse(existing.state);

      if (
        existing.executionId !== job.parentExecutionId ||
        !state.success ||
        state.data.requestHash !== requestHash
      )
        throw new Error("Checkpoint ID already belongs to another request");

      return {
        checkpointId: existing.id,
        executionId: job.childExecutionId,
        replayed: true,
      };
    }

    if (
      conversation?.activeRunId !== parent.runId ||
      parent.status !== "RUNNING" ||
      parent.task.status !== "RUNNING" ||
      parent.run.status !== "RUNNING" ||
      parent.run.cancelRequestedAt
    )
      throw new Error("Parent run is no longer active");

    const child = await tx.agentExecution.findFirstOrThrow({
      where: {
        id: job.childExecutionId,
        runId: parent.runId,
        parentExecutionId: job.parentExecutionId,
        status: "QUEUED",
        task: { parentTaskId: parent.taskId, status: "PENDING" },
      },
      select: {
        id: true,
        taskId: true,
        task: { select: { delegationKey: true } },
      },
    });

    const callId = child.task.delegationKey;
    const calls = job.transcript.filter(
      (item) => item.type === "function_call" && item.callId === callId,
    );
    if (
      calls.length !== 1 ||
      calls[0]?.name !== "delegate_task" ||
      job.transcript.some(
        (item) =>
          item.type === "function_call_output" && item.callId === callId,
      )
    )
      throw new Error(
        "Transcript does not contain the pending delegation call",
      );

    // the worker saves the git draft and stops the sandbox before yielding.
    let workspaceStart: {
      commitSha: string;
      revisionId: string | null;
    } | null = null;
    if (parent.workspaceId) {
      await lockWorkspace(tx, parent.workspaceId);

      const workspace = await tx.workspace.findFirstOrThrow({
        where: {
          id: parent.workspaceId,
          activeWriterExecutionId: null,
          sandboxSessions: {
            none: { status: { in: ["CREATING", "RUNNING", "PAUSED"] } },
          },
        },
        select: {
          baseCommitSha: true,
          currentRevisionId: true,
          currentRevision: { select: { commitSha: true, workspaceId: true } },
        },
      });

      const revision = workspace.currentRevision;
      if (
        workspace.currentRevisionId &&
        (!revision?.commitSha || revision.workspaceId !== parent.workspaceId)
      )
        throw new Error("Workspace checkpoint is invalid");

      const commitSha = revision?.commitSha ?? workspace.baseCommitSha;
      if (commitSha)
        workspaceStart = { commitSha, revisionId: workspace.currentRevisionId };
    }

    const now = await databaseNow(tx);
    if (!parent.leaseExpiresAt || parent.leaseExpiresAt <= now) {
      throw new Error("Parent execution lease is no longer active");
    }

    const cursor = await readCheckpointCursor(tx, job.parentExecutionId);

    await tx.agentCheckpoint.create({
      data: {
        id: job.checkpointId,
        executionId: job.parentExecutionId,
        agentInstanceId: parent.agentInstanceId,
        phase: "WAITING_CHILDREN",
        ...cursor,
        workspaceRevisionId: workspaceStart?.revisionId ?? null,
        state: {
          kind: "delegation",
          schemaVersion: 1,
          requestHash,
          callId,
          childExecutionId: child.id,
          workspaceStart,
          transcript: job.transcript,
        },
      },
    });

    await tx.agentExecution.update({
      where: { id: job.parentExecutionId },
      data: {
        status: "WAITING",
        phase: "WAITING_CHILDREN",
        leaseExpiresAt: null,
        latestCheckpointId: job.checkpointId,
      },
    });
    await tx.agentTask.update({
      where: { id: parent.taskId },
      data: { status: "WAITING" },
    });
    await tx.agentRun.update({
      where: { id: parent.runId },
      data: { status: "WAITING", waitingReason: "CHILD_TASKS" },
    });
    await tx.agentTask.update({
      where: { id: child.taskId },
      data: { status: "READY" },
    });

    // the dispatcher sees the job only after the parent checkpoint commits.
    await tx.outboxEvent.create({
      data: {
        type: "agent.execution.requested",
        aggregateId: child.id,
        deduplicationKey: `agent-execution:${child.id}`,
        payload: { version: 1, executionId: child.id },
      },
    });

    return {
      checkpointId: job.checkpointId,
      executionId: child.id,
      replayed: false,
    };
  });
}
