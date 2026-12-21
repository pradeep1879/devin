import { withConversationLock } from "@repo/db";

 type BuildAgentContextInput = {
  conversationId: string;
  runId: string;
  agentInstanceId: string;
  workingDirectory: string;
  signal: AbortSignal;
};

export const loadAgentContextData = async ({
  runId,
  conversationId,
  agentInstanceId,
  signal,

}: BuildAgentContextInput) => {
  signal.throwIfAborted();

  if(!conversationId || !runId || !agentInstanceId){
    throw new Error("Missing agent instance Ids")
  }

  return await withConversationLock(conversationId, async(tx) => {
    signal.throwIfAborted();
    const assertActive = async () => {
      const run = await tx.agentRun.findFirst({
        where:{
          id: runId,
          conversationId,
          conversation:{
            activeRunId: runId
          },
          status: "RUNNING",
          startedAt: { not: null },
          finishedAt: null,
          leaseExpiresAt: null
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
        status: {in: ["QUEUED", "RUNNING"]},
      },
      select:{
        id: true,
        task: true,
        depth: true,
        summary: true,
        parentAgentId: true,
        summaryThroughSequence: true
      }
    });

    signal.throwIfAborted();
    if(!agent){
      throw new Error("AGENT_NOT_ACTIVE")
    }

    const isMainAgent = agent.parentAgentId === null && agent.depth === 0;

    const previousMessages = isMainAgent ? await tx.chatMessage.findMany({
      where:{
        conversationId,
        run: {
          status: "COMPLETED"
        }
      },
      orderBy: [
        { createdAt: "desc", },
        { id: "desc" },
      ],
      take: 20,
      select:{
        id: true,
        role: true,
        content: true
      }
    }) : [];

    previousMessages.reverse();

    await assertActive();

    return {
      agent, 
      isMainAgent,
      previousMessages
    }
  })
}