import { z } from "zod";

import { prisma } from "../../infra/database/client.ts";
import { ApiError } from "../../shared/errors/application-error.ts";
import { renewExecutionLeaseSchema } from "../agent-run/execution.validation.ts";
import { terminateSandbox } from "./sandbox.service.ts";

const stopInputSchema = renewExecutionLeaseSchema.extend({
  sandboxSessionId: z.string().uuid(),
  workspaceLeaseToken: renewExecutionLeaseSchema.shape.leaseToken,
});

type Transaction = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export async function stopExecutionSandbox(input: z.input<typeof stopInputSchema>) {
  const parsed = stopInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ApiError(
      400,
      parsed.error.issues[0]?.message ?? "Invalid sandbox stop request",
    );
  }

  const {
    executionId,
    workerId,
    leaseToken,
    sandboxSessionId,
    workspaceLeaseToken,
  } = parsed.data;

  // use the same lock order as restore, checkpoint, and heartbeat.
  async function withLockedSession<T>(
    work: (
      tx: Transaction,
      workspaceId: string,
      session: { status: string; providerSandboxId: string | null },
    ) => Promise<T>,
  ) {
    return prisma.$transaction(async (tx) => {
      const [execution] = await tx.$queryRaw<Array<{ workspaceId: string | null }>>`
        SELECT "workspaceId" FROM "AgentExecution"
        WHERE "id" = ${executionId} AND "workerId" = ${workerId}
          AND "leaseToken" = ${leaseToken}
        FOR UPDATE
      `;

      if (!execution?.workspaceId) {
        throw new ApiError(409, "Execution claim has no workspace");
      }

      const workspaceId = execution.workspaceId;
      await tx.$queryRaw`
        SELECT "id" FROM "Workspace" WHERE "id" = ${workspaceId} FOR UPDATE
      `;

      const session = await tx.sandboxSession.findFirst({
        where: { id: sandboxSessionId, workspaceId, providerId: "E2B" },
        select: { status: true, providerSandboxId: true },
      });

      if (!session) {
        throw new ApiError(404, "Sandbox session not found");
      }

      return work(tx, workspaceId, session);
    });
  }

  const alreadyStopped = {
    stopped: true as const,
    sandboxSessionId,
    replayed: true,
  };

  const reservation = await withLockedSession(async (tx, workspaceId, session) => {
    // a successful stop has already released the workspace lease.
    if (session.status === "STOPPED") {
      return null;
    }

    if (session.status !== "RUNNING" || !session.providerSandboxId) {
      throw new ApiError(409, "Sandbox session requires recovery");
    }

    const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`
      SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
    `;

    if (!clock) {
      throw new Error("Could not read the database clock");
    }

    const workspace = await tx.workspace.findFirst({
      where: {
        id: workspaceId,
        activeWriterExecutionId: executionId,
        writeLeaseToken: workspaceLeaseToken,
        writeLeaseExpiresAt: { gt: clock.now },
        executions: {
          some: {
            id: executionId,
            status: "RUNNING",
            leaseExpiresAt: { gt: clock.now },
          },
        },
      },
      select: { id: true },
    });

    if (!workspace) {
      throw new ApiError(409, "Execution or workspace lease lost before sandbox stop");
    }

    return { providerSandboxId: session.providerSandboxId };
  });

  if (!reservation) {
    return alreadyStopped;
  }

  // heartbeat can keep running while e2b handles the request.
  await terminateSandbox(reservation.providerSandboxId);

  return withLockedSession(async (tx, workspaceId, session) => {
    if (session.providerSandboxId !== reservation.providerSandboxId) {
      throw new ApiError(409, "Sandbox session changed during stop");
    }

    if (session.status === "STOPPED") {
      return alreadyStopped;
    }

    if (session.status !== "RUNNING") {
      throw new ApiError(409, "Sandbox session changed during stop");
    }

    const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`
      SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
    `;

    if (!clock) {
      throw new Error("Could not read the database clock");
    }

    await tx.sandboxSession.update({
      where: {
        id: sandboxSessionId,
        status: "RUNNING",
        providerSandboxId: reservation.providerSandboxId,
      },
      data: {
        status: "STOPPED",
        stoppedAt: clock.now,
        lastActivityAt: clock.now,
      },
    });

    // clear only this grant and keep the counter for the next writer.
    await tx.workspace.updateMany({
      where: {
        id: workspaceId,
        activeWriterExecutionId: executionId,
        writeLeaseToken: workspaceLeaseToken,
      },
      data: {
        activeWriterExecutionId: null,
        writeLeaseExpiresAt: null,
      },
    });

    return { stopped: true as const, sandboxSessionId, replayed: false };
  });
}