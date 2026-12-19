import { withConversationLock } from "@repo/db";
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