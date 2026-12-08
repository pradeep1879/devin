import { prisma } from "@repo/db";
import { databaseNow } from "./execution-lock.repository.ts";

export const EXECUTION_LEASE_MS = 60_000;

export async function renewLease(input: {
  executionId: string;
  workerId: string;
  leaseToken: bigint;
}) {
  const { executionId, workerId, leaseToken } = input;
  const leaseLost = { renewed: false as const, reason: "LEASE_LOST" as const };

  return prisma.$transaction(async (tx) => {
    // take the locks in the same order as acquire and save.
    const [execution] = await tx.$queryRaw<
      Array<{ workspaceId: string | null; leaseExpiresAt: Date | null }>
    >`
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
      ? await tx.$queryRaw<
          Array<{ id: string; writeLeaseExpiresAt: Date | null }>
        >`
          SELECT "id", "writeLeaseExpiresAt"
          FROM "Workspace"
          WHERE "id" = ${execution.workspaceId}
            AND "activeWriterExecutionId" = ${executionId}
          FOR UPDATE
        `
      : [];

    // count the time spent waiting for either lock.
    const now = await databaseNow(tx);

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
