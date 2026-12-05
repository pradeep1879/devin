import { z } from "zod";

import { prisma } from "../../infra/database/client.ts";
import { ApiError } from "../../shared/errors/application-error.ts";
import { renewExecutionLeaseSchema } from "../agent-run/execution.validation.ts";
import { createSandbox } from "./sandbox.service.ts";

const prepareInputSchema = renewExecutionLeaseSchema.extend({
  workspaceLeaseToken: renewExecutionLeaseSchema.shape.leaseToken,
});

const workspaceStartSchema = z.object({
  workspaceStart: z.object({
    commitSha: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/),
    revisionId: z.string().uuid().nullable(),
  }),
});

type Transaction = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export async function prepareExecutionSandbox(input: {
  executionId: string;
  workerId: string;
  leaseToken: string;
  workspaceLeaseToken: string;
}) {
  const parsed = prepareInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ApiError(
      400,
      parsed.error.issues[0]?.message ?? "Invalid sandbox request",
    );
  }

  const { executionId, workerId, leaseToken, workspaceLeaseToken } = parsed.data;

  // use the same lease checks before and after calling e2b.
  async function withLease<T>(
    work: (tx: Transaction, workspaceId: string, now: Date) => Promise<T>,
  ) {
    return prisma.$transaction(async (tx) => {
      const [execution] = await tx.$queryRaw<Array<{ workspaceId: string | null; leaseExpiresAt: Date | null; }>>`
        SELECT "workspaceId", "leaseExpiresAt"
        FROM "AgentExecution"
        WHERE "id" = ${executionId} AND "status" = 'RUNNING'
          AND "workerId" = ${workerId} AND "leaseToken" = ${leaseToken}
        FOR UPDATE
      `;

      if (!execution?.workspaceId || !execution.leaseExpiresAt) {
        throw new ApiError(409, "Execution lease lost");
      }

      const [workspace] = await tx.$queryRaw<Array<{ writeLeaseExpiresAt: Date | null }>>`
        SELECT "writeLeaseExpiresAt"
        FROM "Workspace"
        WHERE "id" = ${execution.workspaceId}
          AND "activeWriterExecutionId" = ${executionId}
          AND "writeLeaseToken" = ${workspaceLeaseToken}
        FOR UPDATE
      `;

      const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`
        SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
      `;

      if (!clock) {
        throw new Error("Could not read the database clock");
      }

      if (execution.leaseExpiresAt <= clock.now) {
        throw new ApiError(409, "Execution lease lost");
      }

      if (!workspace?.writeLeaseExpiresAt || workspace.writeLeaseExpiresAt <= clock.now) {
        throw new ApiError(409, "Workspace lease lost");
      }

      return work(tx, execution.workspaceId, clock.now);
    });
  }

  const reservation = await withLease(async (tx, workspaceId, now) => {
    const execution = await tx.agentExecution.findUniqueOrThrow({
      where: { id: executionId },
      select: { effectiveConfig: true, run: { select: { projectId: true } } },
    });

    const start = workspaceStartSchema.safeParse(execution.effectiveConfig);
    if (!start.success) {
      throw new ApiError(409, "Execution has no pinned Git revision");
    }

    const workspace = await tx.workspace.findUniqueOrThrow({
      where: { id: workspaceId },
      select: { workingDirectory: true },
    });

    // use the same reservation if e2b already received the request.
    const existing = await tx.sandboxSession.findFirst({
      where: { workspaceId, status: { in: ["CREATING", "RUNNING", "PAUSED"] } },
    });

    const session = existing ?? await tx.sandboxSession.create({
      data: { workspaceId, providerId: "E2B", status: "CREATING" },
    });

    if (session.providerId !== "E2B" || session.status === "PAUSED") {
      throw new ApiError(409, "Sandbox session requires recovery");
    }

    // leave old reservations for recovery before e2b forgets their keys.
    if (
      !session.providerSandboxId &&
      (session.status !== "CREATING" ||
        now.getTime() - session.createdAt.getTime() >= 60 * 60 * 1000)
    ) {
      throw new ApiError(409, "Sandbox session requires recovery");
    }

    return {
      session,
      workspaceId,
      projectId: execution.run.projectId,
      workingDirectory: workspace.workingDirectory,
      workspaceStart: start.data.workspaceStart,
    };
  });

  let { providerSandboxId, status } = reservation.session;

  if (!providerSandboxId) {
    // let the heartbeat run while e2b starts the sandbox.
    const sandbox = await createSandbox({
      idempotencyKey: reservation.session.id,
      metadata: { sandboxSessionId: reservation.session.id },
      timeoutMs: 15 * 60 * 1000,
      requestTimeoutMs: 30_000,
      lifecycle: { onTimeout: "kill" },
    });

    status = await withLease(async (tx, workspaceId, now) => {
      const session = await tx.sandboxSession.findFirst({
        where: {
          id: reservation.session.id,
          workspaceId,
          status: { in: ["CREATING", "RUNNING"] },
        },
      });

      if(!session ||(session.providerSandboxId && session.providerSandboxId !== sandbox.sandboxId)
      ){
        throw new ApiError(409, "Sandbox reservation changed");
      }

      if(!session.providerSandboxId) {
        // the git restore step will mark the session running.
        await tx.sandboxSession.update({
          where: { id: session.id },
          data: { providerSandboxId: sandbox.sandboxId, lastActivityAt: now },
        });
      }

      return session.status;
    });

    providerSandboxId = sandbox.sandboxId;
  }

  return {
    sandboxSessionId: reservation.session.id,
    providerSandboxId,
    status,
    workspaceId: reservation.workspaceId,
    projectId: reservation.projectId,
    workingDirectory: reservation.workingDirectory,
    workspaceStart: reservation.workspaceStart,
  };
}