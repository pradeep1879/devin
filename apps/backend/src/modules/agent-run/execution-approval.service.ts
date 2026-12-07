import { createHash } from "node:crypto";
import { z } from "zod";

import { prisma } from "../../infra/database/client.ts";
import { ApiError } from "../../shared/errors/application-error.ts";
import { resolveExecutionStartRevision } from "../runs/run.policy.ts";
import { saveAgentCheckpoint } from "./execution-checkpoint.service.ts";
import { renewExecutionLeaseSchema } from "./execution.validation.ts";

const pauseExecutionForApprovalSchema = renewExecutionLeaseSchema.extend({
  approvalId: z.string().uuid(),
  sandboxSessionId: z.string().uuid(),
  workspaceLeaseToken: renewExecutionLeaseSchema.shape.leaseToken,
  approval: z.object({
    type: z.literal("approval_required"),
    callId: z.string().trim().min(1).max(256),
    decision: z.object({
      status: z.literal("approval_required"),
      scope: z.enum(["workspace", "github", "deployment"]),
      requestedCommand: z.string().trim().min(1).max(20_000),
      reason: z.string().trim().min(1).max(1_000),
    }),
  }),
  transcript: z.array(z.record(z.string(), z.json())).min(1).max(256),
});



const approveExecutionSchema = z.object({
  userId: z.string().trim().min(1),
  runId: z.string().uuid(),
  approvalId: z.string().uuid(),
});

const approvalDetails = z.object({
  callId: z.string().min(1),
  scope: z.enum(["workspace", "github", "deployment"]),
  requestedCommand: z.string().min(1),
  reason: z.string().min(1),
});

export const approvalCheckpointStateSchema = z.object({
  schemaVersion: z.literal(1),
  requestHash: z.string().length(64),
  workspaceStart: z.object({
    commitSha: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/),
    revisionId: z.string().uuid().nullable(),
  }),
  transcript: z.array(z.record(z.string(), z.json())).min(1),
  approval: z.discriminatedUnion("status", [
    approvalDetails.extend({ status: z.literal("PENDING") }),
    approvalDetails.extend({
      status: z.literal("APPROVED"),
      approvedByUserId: z.string(),
      approvedAt: z.string(),
      resumeExecutionId: z.string().uuid(),
    }),
  ]),
});

const resumeConfigSchema = z.object({
  allowedTools: z.array(z.string()),
}).catchall(z.json());


const commandSchema = z.object({ command: z.string().trim().min(1) });




export async function pauseExecutionForApproval(
  input: unknown
) {
  const parsed = pauseExecutionForApprovalSchema.safeParse(input);
  if (!parsed.success) {
    throw new ApiError(400, "Invalid approval pause request");
  }

  const {
    executionId, workerId, leaseToken, approvalId, sandboxSessionId,
    workspaceLeaseToken, approval, transcript,
  } = parsed.data;

  // the user approves the exact call still waiting for a result.
  const pendingCalls = transcript.filter(
    (item) => item.type === "function_call" && item.callId === approval.callId,
  );
  const [call] = pendingCalls;

  let args: unknown;
  try {
    args = typeof call?.arguments === "string" ? JSON.parse(call.arguments) : null;
  } catch {
    throw new ApiError(400, "Invalid pending tool arguments");
  }

  const command = commandSchema.safeParse(args);
  if (
    pendingCalls.length !== 1 ||
    call?.name !== "bash" ||
    !command.success ||
    command.data.command !== approval.decision.requestedCommand ||
    transcript.some(
      (item) => item.type === "function_call_output" && item.callId === approval.callId,
    )
  ) {
    throw new ApiError(400, "Approval does not match a pending Bash call");
  }

  const requestHash = createHash("sha256")
    .update(JSON.stringify({
      approval,
      transcript,
      sandboxSessionId,
      workspaceLeaseToken: workspaceLeaseToken.toString(),
    }))
    .digest("hex");

  return prisma.$transaction(async (tx) => {
    // use the same lock order as completion before checking the lease.
    const [conversation] = await tx.$queryRaw<Array<{ id: string; activeRunId: string | null }>>`
      SELECT c."id", c."activeRunId"
      FROM "Conversation" AS c
      JOIN "AgentExecution" AS e ON e."conversationId" = c."id"
      WHERE e."id" = ${executionId}
      FOR UPDATE OF c
    `;

    if (!conversation) throw new ApiError(404, "Execution not found");

    await tx.$queryRaw`
      SELECT "id" FROM "AgentExecution" WHERE "id" = ${executionId} FOR UPDATE
    `;

    const execution = await tx.agentExecution.findFirst({
      where: { id: executionId, workerId, leaseToken, parentExecutionId: null },
      select: {
        runId: true,
        taskId: true,
        agentInstanceId: true,
        workspaceId: true,
        status: true,
        startedAt: true,
        leaseExpiresAt: true,
        run: { select: { status: true, cancelRequestedAt: true } },
        task: { select: { status: true } },
      },
    });

    if (!execution) throw new ApiError(409, "Execution claim is no longer valid");

    // retry with the same approval id if the response was lost.
    const existing = await tx.agentCheckpoint.findUnique({
      where: { id: approvalId },
      select: { executionId: true, state: true },
    });

    if (existing) {
      const saved = z.object({ requestHash: z.string() }).safeParse(existing.state);
      if (
        existing.executionId !== executionId ||
        !saved.success ||
        saved.data.requestHash !== requestHash
      ) {
        throw new ApiError(409, "Approval ID is already used by another request");
      }

      return { approvalId, runId: execution.runId, replayed: true };
    }

    if (
      conversation.activeRunId !== execution.runId ||
      execution.status !== "RUNNING" ||
      execution.run.status !== "RUNNING" ||
      execution.run.cancelRequestedAt !== null ||
      execution.task.status !== "RUNNING" ||
      !execution.workspaceId ||
      !execution.startedAt ||
      !execution.leaseExpiresAt
    ) {
      throw new ApiError(409, "Execution cannot wait for approval");
    }

    await tx.$queryRaw`
      SELECT "id" FROM "Workspace" WHERE "id" = ${execution.workspaceId} FOR UPDATE
    `;

    const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`
      SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
    `;
    if (!clock || execution.leaseExpiresAt <= clock.now) {
      throw new ApiError(409, "Execution lease is no longer active");
    }

    // capture the saved draft only after this sandbox was stopped.
    const workspace = await tx.workspace.findFirst({
      where: {
        id: execution.workspaceId,
        activeWriterExecutionId: null,
        writeLeaseToken: workspaceLeaseToken,
        sandboxSessions: {
          some: {
            id: sandboxSessionId,
            status: "STOPPED",
            providerId: "E2B",
            stoppedAt: { gte: execution.startedAt },
          },
          none: { status: { in: ["CREATING", "RUNNING", "PAUSED"] } },
        },
      },
      select: {
        id: true,
        baseCommitSha: true,
        currentRevisionId: true,
        currentRevision: { select: { workspaceId: true, commitSha: true } },
      },
    });

    if (!workspace) throw new ApiError(409, "Sandbox stop could not be confirmed");

    const workspaceStart = resolveExecutionStartRevision(workspace);

    // keep the approval id so the resume path can find this checkpoint.
    await saveAgentCheckpoint(tx, {
      checkpointId: approvalId,
      executionId,
      agentInstanceId: execution.agentInstanceId,
      phase: "TOOL",
      workspaceStart,
      state: {
        requestHash,
        transcript,
        approval: {
          status: "PENDING",
          callId: approval.callId,
          scope: approval.decision.scope,
          requestedCommand: approval.decision.requestedCommand,
          reason: approval.decision.reason,
        },
      },
    });

    await tx.agentExecution.update({
      where: { id: executionId },
      data: {
        status: "WAITING",
        leaseExpiresAt: null,
      },
    });
    await tx.agentTask.update({
      where: { id: execution.taskId },
      data: { status: "WAITING" },
    });
    await tx.agentRun.update({
      where: { id: execution.runId },
      data: { status: "WAITING", waitingReason: "USER_INPUT" },
    });

    // keep the active run in place while the user decides.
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
        executionId,
        sequence: nextEventSequence - 1n,
        sourceEventId: `approval.requested:${approvalId}`,
        type: "approval.requested",
        visibility: "USER",
        payload: {
          approvalId,
          scope: approval.decision.scope,
          reason: approval.decision.reason,
        },
      },
    });

    return { approvalId, runId: execution.runId, replayed: false };
  });
}



export async function approveExecutionAndResume(
  input: z.input<typeof approveExecutionSchema>,
) {
  const parsed = approveExecutionSchema.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "Invalid approval request");

  const { userId, runId, approvalId } = parsed.data;

  return prisma.$transaction(async (tx) => {
    // lock the owned chat so two approvals can't queue twice.
    const [conversation] = await tx.$queryRaw<
      Array<{ id: string; activeRunId: string | null; status: string; archivedAt: Date | null }>
    >`
      SELECT c."id", c."activeRunId", c."status"::text AS "status", p."archivedAt"
      FROM "AgentRun" AS r
      JOIN "Conversation" AS c ON c."id" = r."conversationId"
      JOIN "Project" AS p ON p."id" = r."projectId"
      WHERE r."id" = ${runId} AND p."userId" = ${userId}
      FOR UPDATE OF c
    `;
    if (!conversation) throw new ApiError(404, "Run not found");

    const [waiting] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT e."id"
      FROM "AgentCheckpoint" AS cp
      JOIN "AgentExecution" AS e ON e."id" = cp."executionId"
      WHERE cp."id" = ${approvalId} AND e."runId" = ${runId}
        AND e."parentExecutionId" IS NULL
      FOR UPDATE OF e
    `;
    if (!waiting) throw new ApiError(404, "Approval not found");

    const checkpoint = await tx.agentCheckpoint.findUniqueOrThrow({
      where: { id: approvalId },
      select: {
        state: true,
        workspaceRevisionId: true,
        execution: {
          select: {
            id: true, taskId: true, agentInstanceId: true, workspaceId: true,
            status: true, latestCheckpointId: true, effectiveConfig: true,
            run: { select: { status: true, waitingReason: true, cancelRequestedAt: true } },
            task: { select: { status: true } },
          },
        },
      },
    });

    const saved = approvalCheckpointStateSchema.safeParse(checkpoint.state);
    if (!saved.success) throw new ApiError(409, "Approval checkpoint is invalid");

    const state = saved.data;
    // a second click gets the execution queued by the first one.
    if (state.approval.status === "APPROVED") {
      return { approvalId, runId, executionId: state.approval.resumeExecutionId, replayed: true };
    }

    const prior = checkpoint.execution;
    if (
      conversation.activeRunId !== runId ||
      conversation.status !== "ACTIVE" ||
      conversation.archivedAt !== null ||
      prior.status !== "WAITING" ||
      prior.latestCheckpointId !== approvalId ||
      prior.run.status !== "WAITING" ||
      prior.run.waitingReason !== "USER_INPUT" ||
      prior.run.cancelRequestedAt !== null ||
      prior.task.status !== "WAITING" ||
      !prior.workspaceId
    ) {
      throw new ApiError(409, "Run is no longer waiting for this approval");
    }

    await tx.$queryRaw`
      SELECT "id" FROM "Workspace" WHERE "id" = ${prior.workspaceId} FOR UPDATE
    `;

    const workspace = await tx.workspace.findFirst({
      where: {
        id: prior.workspaceId,
        status: "READY",
        activeWriterExecutionId: null,
        sandboxSessions: { none: { status: { in: ["CREATING", "RUNNING", "PAUSED"] } } },
      },
      select: {
        id: true,
        baseCommitSha: true,
        currentRevisionId: true,
        currentRevision: { select: { workspaceId: true, commitSha: true } },
      },
    });
    if (!workspace) throw new ApiError(409, "Workspace is unavailable for resume");

    // the approval applies to the draft the user reviewed.
    const workspaceStart = resolveExecutionStartRevision(workspace);
    if (
      workspaceStart.revisionId !== checkpoint.workspaceRevisionId ||
      workspaceStart.revisionId !== state.workspaceStart.revisionId ||
      workspaceStart.commitSha !== state.workspaceStart.commitSha
    ) {
      throw new ApiError(409, "Workspace changed while approval was pending");
    }

    const config = resumeConfigSchema.safeParse(prior.effectiveConfig);
    if (!config.success || !config.data.allowedTools.includes("bash")) {
      throw new ApiError(409, "Bash is unavailable for this execution");
    }

    const { _max } = await tx.agentExecution.aggregate({
      where: { taskId: prior.taskId },
      _max: { attemptNumber: true },
    });
    const now = new Date();

    // the task can have only one active attempt.
    await tx.agentExecution.update({
      where: { id: prior.id },
      data: { status: "INTERRUPTED", finishedAt: now },
    });

    const resumed = await tx.agentExecution.create({
      data: {
        runId,
        conversationId: conversation.id,
        taskId: prior.taskId,
        agentInstanceId: prior.agentInstanceId,
        workspaceId: prior.workspaceId,
        attemptNumber: (_max.attemptNumber ?? 0) + 1,
        effectiveConfig: {
          ...config.data,
          workspaceStart,
          resumeFromCheckpointId: approvalId,
        },
      },
      select: { id: true },
    });

    await tx.agentCheckpoint.update({
      where: { id: approvalId },
      data: {
        state: {
          ...state,
          approval: {
            ...state.approval,
            status: "APPROVED",
            approvedByUserId: userId,
            approvedAt: now.toISOString(),
            resumeExecutionId: resumed.id,
          },
        },
      },
    });

    await tx.agentTask.update({
      where: { id: prior.taskId },
      data: { status: "READY" },
    });
    await tx.agentRun.update({
      where: { id: runId },
      data: { status: "QUEUED", waitingReason: null },
    });

    const { nextEventSequence } = await tx.conversation.update({
      where: { id: conversation.id },
      data: { nextEventSequence: { increment: 1 } },
      select: { nextEventSequence: true },
    });
    await tx.runEvent.create({
      data: {
        conversationId: conversation.id,
        runId,
        agentInstanceId: prior.agentInstanceId,
        executionId: resumed.id,
        sequence: nextEventSequence - 1n,
        sourceEventId: `approval.approved:${approvalId}`,
        type: "approval.approved",
        visibility: "USER",
        payload: { approvalId, executionId: resumed.id, status: "QUEUED" },
      },
    });

    // commit the queue request with the approval.
    await tx.outboxEvent.create({
      data: {
        type: "agent.execution.requested",
        aggregateId: resumed.id,
        deduplicationKey: `agent-approval:${approvalId}`,
        payload: { version: 1, executionId: resumed.id },
      },
    });

    return { approvalId, runId, executionId: resumed.id, replayed: false };
  }, { isolationLevel: "ReadCommitted" });
}
