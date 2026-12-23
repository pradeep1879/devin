import { withConversationLock } from "@repo/db";
import type { AgentRunJobData } from "@repo/redis";

export const consumePendingMessages = async (
  {runId, conversationId}: AgentRunJobData,
  signal: AbortSignal
) => {
  signal.throwIfAborted();

  if (!runId || !conversationId) {
    throw new Error("Missing agent run IDs");
  }

  return await withConversationLock(conversationId, async(tx) => {
    signal.throwIfAborted();

    // condition for a valid active run

    const activeRun = () => ({
      id: runId,
      conversationId,

      conversation: {
        activeRunId: runId
      },
      status: "RUNNING" as const,

      startedAt: {
        not: null
      },
      finishedAt: null,

      leaseExpiresAt: {
        gt: new Date()
      }
    })


    const run = await tx.agentRun.findFirst({
      where: activeRun(),
      select:{
        cancelRequestedAt: true
      }
    });

    if(!run){
      throw new Error("LEASE_LOST")
    }
    if(run.cancelRequestedAt){
      throw new Error("CANCEL_REQUESTED")
    }

    // fetch pending user message
    const pending = {
      runId,
      conversationId,
      role: "USER" as const,
      consumedAt: null
    };

    const messages = await tx.chatMessage.findMany({
      where: pending,
      orderBy: [
        { createdAt: "asc" }, //postgreSQL first sorts by id. it only uses createdAt when two ids are equal.
        { id: "asc" },
      ],
      select:{
        id: true,
        content: true
      }
    });

    const first = messages[0];
    if(!first) return [];

    // find the main agent;
    let agent = await tx.agentInstance.findFirst({
      where: {
        runId,
        parentAgentId: null,
        depth: 0,
      },

      select: {
        id: true,
      },
    });

    if(!agent){
      agent = await tx.agentInstance.create({
        data:{
          runId,
          status: "RUNNING",
          task: first.content
        },
        select:{
          id: true,
        }
      })
    }


    // get the last message sequence
    const agentInstanceId = agent.id

    const last = await tx.agentMessage.findFirst({
      where:{
        agentInstanceId
      },
      orderBy: {
        sequence: "desc"
      },
      select:{
        sequence: true
      }
    });


    // prepare agent messages

    const entries = messages.map((message, index) => ({
      agentInstanceId,
      sequence: (last?.sequence ?? 0) + index + 1,
      role: "USER" as const,
      
      content: {
        chatMessageId: message.id,
        text: message.content
      }
    }));

    // save agent messages
    await tx.agentMessage.createMany({
      data: entries
    });


    //mark the selected messasge as consumed
    const { count } = await tx.chatMessage.updateMany({
      where: {
        ...pending,
        id: {
          in: messages.map((message) => message.id),
        },
        run: {
          ...activeRun(),
          cancelRequestedAt: null,
        },
      },
      data: {
        consumedAt: new Date(),
      },
    });


    signal.throwIfAborted();

    if(count !== messages.length){
      throw new Error("Message consumption conflict")
    }

    return entries;
  })
}

