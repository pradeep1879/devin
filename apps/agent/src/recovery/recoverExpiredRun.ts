import { withConversationLock } from "@repo/db"
import type { AgentRunJobData } from "@repo/redis";

export const recoverExpiredRun = async ({
  runId,
  conversationId
}: AgentRunJobData) => {
  if (!runId || !conversationId) {
    throw new Error("Missing agent run IDs");
  }
  try {
    return await withConversationLock(conversationId, async(tx) => {
    const agentRun = await tx.agentRun.findFirst({
      where:{
        id: runId,
        conversationId,
        conversation: { activeRunId: runId }
      },
      select: { cancelRequestedAt: true }
    });

    if(!agentRun){
      return false;
    }
  
    const now = new Date();
    const cancelled = agentRun.cancelRequestedAt !== null;

    const { count } = await tx.agentRun.updateMany({
      where:{
        id: runId,
        conversationId,
        status: "RUNNING",
        finishedAt: null,
        leaseExpiresAt: { lte: now },
        cancelRequestedAt: agentRun.cancelRequestedAt,
      },
      data:{
        status: cancelled ? "CANCELLED" : "FAILED",
        error: cancelled ? null : "Agent lease expired",
        finishedAt: now,
        leaseExpiresAt: null
      }
    });

    if(count === 0) return false;

    // preparesandbox restore the last checkpoint on the next run.
    await tx.sandboxSession.updateMany({
      where:{ conversationId , status: { in: ["RUNNING", "PAUSED"] } },
      data:{ status: "FAILED"}
    });

    await tx.conversation.update({
      where: { id: conversationId, activeRunId: runId },
      data: { activeRunId: null },
    });

    return true;
  })
  } catch (error) {
    if (error instanceof Error && error.message === "Conversation not found") {
      return false;
    }
    throw error;
  }
}