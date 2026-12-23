import { withConversationLock, } from "@repo/db";
import type { AgentRunJobData } from "@repo/redis";

type AgentReply = {
  agentInstanceId: string;
  afterSequence: number;
  text: string;
}

type CompletionResult = "CONTINUE" | "COMPLETED"

export const completeAgentRunIfIdle = async (
  { runId, conversationId }: AgentRunJobData,
  agentReply: AgentReply,
  signal: AbortSignal,
): Promise<CompletionResult> => {

  signal.throwIfAborted();

  if(!runId || !conversationId){
    throw new Error("Missing agent Ids")
  }

  const { agentInstanceId, afterSequence, text} = agentReply;

  if (!agentInstanceId ||!Number.isSafeInteger(afterSequence) ||afterSequence < 1){
    throw new Error("Invalid reply position");
  }

  if (!text.trim()) {
    throw new Error("Empty assistant reply");
  }

  return await withConversationLock(conversationId, async(tx) => {
    //define valid run condition;
    const activeRun = () => ({
      id: runId,
      conversationId,
      conversation:{
        activeRunId: runId
      },
      status: "RUNNING" as const,
      startedAt: { not: null },
      finishedAt: null,
      leaseExpiresAt: {
        gt: new Date()
      }
    });

    // verify ownership and cancellation
    async function assertActive() {
      signal.throwIfAborted();

      const run = await tx.agentRun.findFirst({
        where: activeRun(),
        select:{
          cancelRequestedAt: true,
        }
      });

      signal.throwIfAborted();

      if (!run) {
        throw new Error("LEASE_LOST");
      }

      if (run.cancelRequestedAt) {
        throw new Error("CANCEL_REQUESTED");
      }
    }


    await assertActive();

    // verify the latest agent message
    const last = await tx.agentMessage.findFirst({
      where:{
        agentInstanceId,
        agentInstance:{
          runId,
          parentAgentId: null,
          depth: 0,
          finishedAt:null,
          status:{
            in: ["QUEUED", "RUNNING"]
          }
        }
      },
      orderBy:{
        sequence: "desc" 
      },
      select:{
        sequence: true
      }
    });

    if (last?.sequence !== afterSequence) {
        throw new Error("STALE_REPLY");
    }

    // save the user-visible assistant response
    const chat = await tx.chatMessage.create({
      data:{
        conversationId,
        runId,
        role: "ASSISTANT",
        content: text
      },
      select:{
        id: true
      }
    });

    // save the internal agetn response
    await tx.agentMessage.create({
      data:{
        agentInstanceId,
        sequence: afterSequence + 1,
        role: "ASSISTANT",
        content:{
          chatMessageId: chat.id,
          text
        }
      }
    });

    // check whether a follow-up message exits
    const pending = await tx.chatMessage.findFirst({
      where: {
        conversationId,
        runId,
        role: "USER",
        consumedAt: null,
      },
      select: {
        id: true,
      },
    });

    if(pending){
      await assertActive()
      return "CONTINUE"
    }

    signal.throwIfAborted();
    const finishedAt = new Date();

    //complete the agent run
    const { count } = await tx.agentRun.updateMany({
      where: {
        ...activeRun(),
        cancelRequestedAt: null,
      },

      data: {
        status: "COMPLETED",
        finishedAt,
        leaseExpiresAt: null,
      },
    });

    if (count !== 1) {
      throw new Error("LEASE_LOST");
    }

    // complete the main agentInstance
    await tx.agentInstance.update({
      where: {
        id: agentInstanceId,
        runId,
      },
      data: {
        status: "COMPLETED",
        finishedAt,
        result: text,
      },
    });

    //release the conversation

    await tx.conversation.update({
      where: {
        id: conversationId,
        activeRunId: runId,
      },

      data: {
        activeRunId: null,
      },
    });

    signal.throwIfAborted();

    return "COMPLETED";
  })
}