import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "@repo/db";
import {
  databaseNow,
  lockExecution,
  lockExecutionConversation,
} from "../execution/execution-lock.repository.ts";

type WorkerCompletion = {
  executionId: string;
  workerId: string;
  leaseToken: string;
  result: {
    status: "completed" | "failed";
    summary: string;
    decisions?: string[];
    unresolvedIssues?: string[];
  };
};

type ExpiredChild = { executionId: string; recoverExpiredLease: true };
type CompletionReceipt = { resumeExecutionId: string; replayed: boolean };

export function finishChildExecution(
  input: WorkerCompletion,
): Promise<CompletionReceipt>;


export function finishChildExecution(
  input: ExpiredChild,
): Promise<CompletionReceipt | { status: "skipped" }>;


export async function finishChildExecution(
  input: WorkerCompletion | ExpiredChild,
) {
  const executionId = z.uuid().parse(input.executionId);
  const recovering = "recoverExpiredLease" in input;
  const lease = recovering
    ? null
    : z
        .object({
          workerId: z.string().trim().min(1),
          leaseToken: z
            .string()
            .regex(/^[1-9]\d{0,18}$/)
            .transform(BigInt),
        })
        .parse(input);
  const result = z
    .object({
      status: z.enum(["completed", "failed"]),
      summary: z.string().trim().min(1).max(20_000),
      decisions: z.array(z.string()).default([]),
      unresolvedIssues: z.array(z.string()).default([]),
    })
    .parse(
      recovering
        ? {
            status: "failed",
            summary: "The child agent's worker stopped responding.",
          }
        : input.result,
    );

  const skipped = { status: "skipped" as const };
  const requestHash = createHash("sha256")
    .update(JSON.stringify(result))
    .digest("hex");

  return prisma.$transaction(async (tx) => {
    const conversation = await lockExecutionConversation(tx, executionId);
    await lockExecution(tx, executionId);

    const child = await tx.agentExecution.findFirst({
      where: {
        id: executionId,
        ...(lease ?? {}),
        parentExecutionId: { not: null },
        workspaceId: null,
      },
      select: {
        runId: true,
        conversationId: true,
        taskId: true,
        agentInstanceId: true,
        parentExecutionId: true,
        status: true,
        leaseExpiresAt: true,
        run: { select: { status: true, cancelRequestedAt: true } },
        task: {
          select: { status: true, parentTaskId: true, delegationKey: true },
        },
      },
    });

    if (!child?.parentExecutionId) {
      if (recovering) return skipped;
      throw new Error("Child execution lease is no longer active");
    }

    if (
      !recovering &&
      (child.status === "COMPLETED" || child.status === "FAILED")
    ) {
      // the result also holds the receipt for a duplicate completion call.
      const communication = await tx.agentCommunication.findFirst({
        where: {
          senderExecutionId: executionId,
          taskId: child.taskId,
          type: "RESULT",
        },
        select: { content: true },
      });
      const saved = z
        .object({
          requestHash: z.string(),
          resumeExecutionId: z.uuid(),
        })
        .safeParse(communication?.content);

      if (!saved.success || saved.data.requestHash !== requestHash) {
        throw new Error("Child completion conflicts with the saved result");
      }
      return {
        resumeExecutionId: saved.data.resumeExecutionId,
        replayed: true,
      };
    }

    if (
      conversation?.activeRunId !== child.runId ||
      child.status !== "RUNNING" ||
      child.task.status !== "RUNNING" ||
      child.run.status !== "RUNNING" ||
      child.run.cancelRequestedAt
    ) {
      if (recovering) return skipped;
      throw new Error("Child execution is no longer active");
    }

    await lockExecution(tx, child.parentExecutionId);
    const parent = await tx.agentExecution.findFirstOrThrow({
      where: {
        id: child.parentExecutionId,
        runId: child.runId,
        status: "WAITING",
        phase: "WAITING_CHILDREN",
        leaseExpiresAt: null,
        task: { status: "WAITING" },
      },
      select: {
        id: true,
        taskId: true,
        agentInstanceId: true,
        workspaceId: true,
        attemptNumber: true,
        effectiveConfig: true,
        parentExecutionId: true,
        latestCheckpoint: {
          select: {
            id: true,
            executionId: true,
            phase: true,
            workspaceRevisionId: true,
            state: true,
          },
        },
      },
    });

    const checkpoint = parent.latestCheckpoint;
    if (
      !checkpoint ||
      checkpoint.executionId !== parent.id ||
      checkpoint.phase !== "WAITING_CHILDREN"
    ) {
      throw new Error("Parent delegation checkpoint is unavailable");
    }

    const saved = z
      .object({
        kind: z.literal("delegation"),
        childExecutionId: z.uuid(),
        callId: z.string().min(1),
        workspaceStart: z
          .object({
            commitSha: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/),
            revisionId: z.uuid().nullable(),
          })
          .nullable(),
      })
      .parse(checkpoint.state);

    // the saved attempt may have yielded to a grandchild before finishing.
    const expectedChild = await tx.agentExecution.findFirst({
      where: {
        id: saved.childExecutionId,
        runId: child.runId,
        parentExecutionId: parent.id,
        taskId: child.taskId,
        agentInstanceId: child.agentInstanceId,
      },
      select: { id: true },
    });
    if (
      !expectedChild ||
      child.task.parentTaskId !== parent.taskId ||
      saved.callId !== child.task.delegationKey ||
      checkpoint.workspaceRevisionId !==
        (saved.workspaceStart?.revisionId ?? null)
    )
      throw new Error("Child result does not match the parent's checkpoint");

    const now = await databaseNow(tx);
    if (recovering) {
      if (!child.leaseExpiresAt || child.leaseExpiresAt > now) return skipped;
    } else if (!child.leaseExpiresAt || child.leaseExpiresAt <= now) {
      throw new Error("Child execution lease has expired");
    }

    const config = z.record(z.string(), z.json()).parse(parent.effectiveConfig);
    delete config.resumeFromCheckpointId;
    delete config.workspaceStart;

    const resumeExecutionId = randomUUID();
    const communication = await tx.agentCommunication.create({
      data: {
        conversationId: child.conversationId,
        runId: child.runId,
        senderAgentId: child.agentInstanceId,
        recipientAgentId: parent.agentInstanceId,
        senderExecutionId: executionId,
        taskId: child.taskId,
        type: "RESULT",
        content: {
          ...result,
          agentId: child.agentInstanceId,
          filesChanged: [],
          callId: saved.callId,
          resumeExecutionId,
          requestHash,
        },
      },
      select: { id: true },
    });

    const status = result.status === "completed" ? "COMPLETED" : "FAILED";
    await tx.agentExecution.update({
      where: { id: executionId },
      data: {
        status,
        phase: "FINALIZING",
        leaseExpiresAt: null,
        finishedAt: now,
        ...(recovering && {
          leaseToken: { increment: 1n },
          errorCode: "EXECUTION_INTERRUPTED",
          errorMessage: result.summary,
        }),
      },
    });
    await tx.agentTask.update({
      where: { id: child.taskId },
      data: { status, resultSummary: result.summary, finishedAt: now },
    });

    // retire the waiting attempt before creating another for the same task.
    await tx.agentExecution.update({
      where: { id: parent.id },
      data: { status: "INTERRUPTED", finishedAt: now },
    });
    await tx.agentExecution.create({
      data: {
        id: resumeExecutionId,
        conversationId: child.conversationId,
        runId: child.runId,
        taskId: parent.taskId,
        agentInstanceId: parent.agentInstanceId,
        parentExecutionId: parent.parentExecutionId,
        workspaceId: parent.workspaceId,
        attemptNumber: parent.attemptNumber + 1,
        effectiveConfig: {
          ...config,
          ...(saved.workspaceStart
            ? { workspaceStart: saved.workspaceStart }
            : {}),
          resumeFromDelegationCheckpointId: checkpoint.id,
          delegationResultId: communication.id,
        },
      },
    });
    await tx.agentTask.update({
      where: { id: parent.taskId },
      data: { status: "READY" },
    });
    await tx.agentRun.update({
      where: { id: child.runId },
      data: { status: "QUEUED", waitingReason: null },
    });

    await tx.outboxEvent.create({
      data: {
        type: "agent.execution.requested",
        aggregateId: resumeExecutionId,
        deduplicationKey: `agent-execution:${resumeExecutionId}`,
        payload: { version: 1, executionId: resumeExecutionId },
      },
    });

    return { resumeExecutionId, replayed: false };
  });
}
