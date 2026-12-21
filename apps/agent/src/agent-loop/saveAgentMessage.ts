import type { AgentRunJobData } from "@repo/redis";
import type { AgentMessageInput } from "./message.types";
import { withConversationLock } from "@repo/db";

export const saveAgentMessage = async (
  { runId, conversationId }: AgentRunJobData,
  agentInstanceId: string,
  message: AgentMessageInput,
  signal: AbortSignal
) => {
  signal.throwIfAborted();
  if (!runId || !conversationId || !agentInstanceId) {
    throw new Error("Missing agent message IDs");
  }

  return withConversationLock(conversationId, async(tx) => {
    signal.throwIfAborted();

    async function assertActive() {
      signal.throwIfAborted()
      const run = await tx.agentRun.findFirst({
        where:{
          id: runId,
          conversationId,
          conversation:{
            activeRunId: runId
          },
          status: "RUNNING" as const,
          finishedAt: null,
          startedAt: { not: null },
          leaseExpiresAt: { gt: new Date() },
        },
        select:{
          cancelRequestedAt: true,
        }
      });

      signal.throwIfAborted();

      if(!run){
        throw new Error("LEASE_LOST")
      }
      if(run.cancelRequestedAt){
        throw new Error("CANCEL_REQUESTED")
      }
    }

    await assertActive();

    const agent = await tx.agentInstance.findFirst({
      where:{
        id: agentInstanceId,
        runId,
        status: "RUNNING" as const,
        finishedAt: null,
      },
      select:{
        id: true,
      }
    });

    if(!agent){
      throw new Error("AGENT_INACTIVE")
    }

    // find the last message
    const last = await tx.agentMessage.findFirst({
      where:{
        agentInstanceId
      },
      orderBy:{
        sequence: "desc"
      },
      select:{
        sequence: true
      }
    });

    const nextSequence = (last?.sequence ?? 0 ) + 1;

    const saved = await tx.agentMessage.create({
      data:{
        agentInstanceId,
        sequence: nextSequence,
        role: message.role,
        content: message.content
      },
      select:{
        id: true,
        sequence: true,
      }
    });

    await assertActive();
    return saved;
  })
}