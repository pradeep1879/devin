import { prisma } from "../../infra/database/client.ts";
import { ApiError } from "../../shared/errors/application-error.ts";
import { renewExecutionLeaseSchema } from "../agent-run/execution.validation.ts";

export async function acquireWorkspaceWriteLease(input: {
  executionId: string;
  workerId: string;
  leaseToken: string;
}) {
  const parsed = renewExecutionLeaseSchema.safeParse(input);

  if (!parsed.success) {
    throw new ApiError(
      400,
      parsed.error.issues[0]?.message ?? "Invalid workspace lease request",
    );
  }

  const { executionId, workerId, leaseToken } = parsed.data;

  return prisma.$transaction(async (tx) => {
    // lock execution first
    const [execution] = await tx.$queryRaw<Array<{ workspaceId: string | null; workerId: string | null; status: string; leaseToken: bigint; leaseExpiresAt: Date | null;}>>`
      SELECT "workspaceId", "workerId", "status"::text AS "status",
             "leaseToken", "leaseExpiresAt"
      FROM "AgentExecution"
      WHERE "id" = ${executionId}
      FOR UPDATE
    `;

    if (!execution) {
      return { acquired: false as const, reason: "LEASE_LOST" as const };
    }

    if (!execution.workspaceId) {
      return { acquired: false as const, reason: "WORKSPACE_NOT_ASSIGNED" as const };
    }

    const workspaceId = execution.workspaceId;

    // only one request can check and change the writer at a time.
    const [workspace] = await tx.$queryRaw<Array<{ status: string; activeWriterExecutionId: string | null; writeLeaseToken: bigint; writeLeaseExpiresAt: Date | null; }>>`
      SELECT "status"::text AS "status", "activeWriterExecutionId",
             "writeLeaseToken", "writeLeaseExpiresAt"
      FROM "Workspace"
      WHERE "id" = ${workspaceId}
      FOR UPDATE
    `;

    // asking postgresql for the current timestamp.
    const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`
      SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
    `;

    if (!clock) {
      throw new ApiError(403, "Could not read the database clock");
    }

    const now = clock.now;

    if(
      execution.status !== "RUNNING" ||
      execution.workerId !== workerId ||
      execution.leaseToken !== leaseToken ||
      !execution.leaseExpiresAt ||
      execution.leaseExpiresAt <= now
    ){
      return { acquired: false as const, reason: "LEASE_LOST" as const };
    }

    if(!workspace || workspace.status !== "READY"){
      return { acquired: false as const, reason: "WORKSPACE_NOT_READY" as const };
    }

    if(workspace.activeWriterExecutionId){
      const expiresAt = workspace.writeLeaseExpiresAt;

      // the old sandbox might still be running after the lease expires.
      if (!expiresAt || expiresAt <= now) {
        return { acquired: false as const, reason: "RECOVERY_REQUIRED" as const };
      }

      if(workspace.activeWriterExecutionId !== executionId){
        return { acquired: false as const, reason: "WORKSPACE_BUSY" as const };
      }

      // a retry gets the same lease.
      return {
        acquired: true as const,
        workspaceId,
        workspaceLeaseToken: workspace.writeLeaseToken.toString(),
        workspaceLeaseExpiresAt: expiresAt.toISOString(),
      };
    }

    const liveSession = await tx.sandboxSession.findFirst({
      where: {
        workspaceId,
        status: { in: ["CREATING", "RUNNING", "PAUSED"] },
      },
      select: { id: true },
    });

    if (liveSession) {
      return { acquired: false as const, reason: "RECOVERY_REQUIRED" as const };
    }

    const workspaceLeaseExpiresAt = execution.leaseExpiresAt;

    // a new token makes late saves from the previous lease fail.
    const updated = await tx.workspace.update({
      where: { id: workspaceId },
      data: {
        activeWriterExecutionId: executionId,
        writeLeaseToken: { increment: 1n },
        writeLeaseExpiresAt: workspaceLeaseExpiresAt,
      },
      select: { writeLeaseToken: true },
    });

    return {
      acquired: true as const,
      workspaceId,
      workspaceLeaseToken: updated.writeLeaseToken.toString(),
      workspaceLeaseExpiresAt: workspaceLeaseExpiresAt.toISOString(),
    };
  });
}