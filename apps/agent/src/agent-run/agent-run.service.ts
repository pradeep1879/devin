import { prisma, withConversationLock } from "@repo/db";
import type { AgentRunJobData } from "@repo/redis";

const RUN_LEASE_MS = 90_000;

export async function claimAgentRun({
  runId,
  conversationId,
}: AgentRunJobData): Promise<boolean> {

  if (!runId || !conversationId) {
    throw new Error("Missing agent run IDs");
  }

  try {
    return await withConversationLock(
      conversationId,
      async (tx) => {

        const startedAt = new Date();

        const leaseExpiresAt = new Date(
          startedAt.getTime() + RUN_LEASE_MS
        );

        const { count } = await tx.agentRun.updateMany({
          where: {
            id: runId,
            conversationId,
            conversation: {
              activeRunId: runId,
            },
            status: "QUEUED",
            cancelRequestedAt: null,
            startedAt: null,
            finishedAt: null,
          },

          data: {
            status: "RUNNING",
            startedAt,
            leaseExpiresAt,
          },
        });

        return count === 1;
      }
    );
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "Conversation not found"
    ) {
      return false;
    }

    throw error;
  }
}


type LeaseRenewalResult =
  | "RENEWED"
  | "CANCEL_REQUESTED"
  | "LEASE_LOST";

export async function renewRunLease({
  runId,
  conversationId,
}: AgentRunJobData): Promise<LeaseRenewalResult> {

  if (!runId || !conversationId) {
    throw new Error("Missing agent run IDs");
  }

  return prisma.$transaction(
    async (tx): Promise<LeaseRenewalResult> => {

      const [run] = await tx.$queryRaw<{leaseExpiresAt: Date | null;cancelRequestedAt: Date | null;}[]>`
        SELECT
          r."leaseExpiresAt",
          r."cancelRequestedAt"
        FROM "AgentRun" AS r
        JOIN "Conversation" AS c
          ON c."id" = r."conversationId"
        WHERE r."id" = ${runId}
          AND r."conversationId" = ${conversationId}
          AND c."activeRunId" = r."id"
          AND r."status" = 'RUNNING'
          AND r."startedAt" IS NOT NULL
          AND r."finishedAt" IS NULL
        FOR UPDATE OF r
      `;

      const now = Date.now();

      if(!run?.leaseExpiresAt ||run.leaseExpiresAt.getTime() <= now){
        return "LEASE_LOST";
      }

      if(run.cancelRequestedAt) {
        return "CANCEL_REQUESTED";
      }

      await tx.agentRun.update({
        where: {
          id: runId,
        },
        data: {
          leaseExpiresAt: new Date(now + RUN_LEASE_MS),
        },
        select: {
          id: true,
        },
      });

      return "RENEWED";
    }
  );
}