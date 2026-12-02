import z from "zod";
import { ApiError } from "../../shared/errors/application-error";
import { prisma } from "../../infra/database/client";


const EXECUTION_LEASE_MS=60_000;

const claimAgentExecutionSchema = z.object({
  executionId: z.string().uuid("Invalid executionId"),
  workerId: z.string().trim().min(1).max(128),
});

const renewExecutionLeaseSchema = claimAgentExecutionSchema.extend({
  // the worker gets a string over JSON, but the database stores a BigInt.
  leaseToken: z.string().regex(/^[1-9]\d{0,18}$/, "Invalid lease token").
              transform((token) => BigInt(token)) // convert the validation JSON string.
              .pipe(
                z.bigint().max(9_223_372_036_854_775_807n, "Invalid lease token")
              )
});

const completeAgentExecutionSchema = renewExecutionLeaseSchema.extend({
  reply: z.string().trim().min(1).max(20_000),
});


export async function claimAgentExecution(input: {
  executionId: string;
  workerId: string;
}) {
  const parsed = claimAgentExecutionSchema.safeParse(input);

  if (!parsed.success) {
    throw new ApiError(
      400,
      parsed.error.issues[0]?.message ?? "Invalid execution claim",
    );
  }

  const { executionId, workerId } = parsed.data;

  // save the claim, statuses, and event together so they stay in sync.
  return prisma.$transaction(async (tx) => {
    // bullMQ gives us an execution ID. Find its chat and take the same
    // lock that createRunForMessage uses.
    const [conversation] = await tx.$queryRaw<
      Array<{ id: string; activeRunId: string | null }>
    >`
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
      SELECT statement_timestamp() AS "now"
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
}){
  const parsed = renewExecutionLeaseSchema.safeParse(input);

  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid execution heartbeat");
  }

  const { executionId, workerId, leaseToken } = parsed.data;

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`
      SELECT "id" 
      FROM "AgentExecution"
      WHERE "id" = ${executionId}
      FOR UPDATE
    `;

     // use one database timestamp for both the check and the new expiry.
    const [lease] = await tx.$queryRaw<Array<{ leaseExpiresAt: Date }>>`
      WITH heartbeat AS (
        SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
      )
      UPDATE "AgentExecution" AS e
      SET
        "heartbeatAt" = heartbeat."now",
        "leaseExpiresAt" =
          heartbeat."now" + (${EXECUTION_LEASE_MS}::int * INTERVAL '1 millisecond'),
        "updatedAt" = heartbeat."now"
      FROM heartbeat
      WHERE e."id" = ${executionId}
        AND e."status" = 'RUNNING'
        AND e."workerId" = ${workerId}
        AND e."leaseToken" = ${leaseToken}
        AND e."leaseExpiresAt" > heartbeat."now"
      RETURNING e."leaseExpiresAt"
    `;

    if (!lease) {
      return { renewed: false as const, reason: "LEASE_LOST" as const };
    }

    return {
      renewed: true as const,
      leaseExpiresAt: lease.leaseExpiresAt.toISOString(),
    };
  })
}



