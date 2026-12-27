import { withConversationLock, type Prisma } from "@repo/db";
import type { AgentRunJobData } from "@repo/redis";

export const MAX_DEPTH = 2;
export const MAX_CHILDREN = 2;

type SubagentInput = AgentRunJobData & {
  parentAgentId: string;
  signal: AbortSignal;
};

type CreateSubagentInput = SubagentInput & {
  task: string;
};

type AgentReply = {
  agentInstanceId: string;
  afterSequence: number;
  text: string;
};

type FinishSubagentInput = SubagentInput & {
  childAgentId: string;
} & ({ status: "COMPLETED"; reply: AgentReply } | { status: "FAILED"; error: string });


async function assertActive(tx: Prisma.TransactionClient, 
  { runId, conversationId, signal }: SubagentInput
) {
      signal.throwIfAborted();

      const run = await tx.agentRun.findFirst({
        where: {
          id: runId,
          conversationId,
          conversation: {
            activeRunId: runId,
          },
          status: "RUNNING",
          startedAt: { not: null },
          finishedAt: null,
          leaseExpiresAt: { gt: new Date() },
        },
        select: {
          cancelRequestedAt: true,
        },
      });

      signal.throwIfAborted();

      if (!run) {
        throw new Error("LEASE_LOST");
      }

      if (run.cancelRequestedAt) {
        throw new Error("CANCEL_REQUESTED");
      }
}



export const createSubagent = async ({
  runId,
  conversationId,
  parentAgentId,
  task,
  signal
}: CreateSubagentInput) => {
  signal.throwIfAborted();
  if (!runId || !conversationId || !parentAgentId) {
    throw new Error("Missing subagent IDs");
  }

  if (!task.trim()) {
    throw new Error("EMPTY_SUBAGENT_TASK");
  }

  return await withConversationLock(conversationId, async (tx) => {

    const input = {
      runId,
      signal,
      conversationId,
      parentAgentId,
    } 

    await assertActive(tx, input);

    const parent = await tx.agentInstance.findFirst({
      where:{
        id: parentAgentId,
        runId,
        status: "RUNNING",
        finishedAt: null,
      },
      select:{
        depth: true,
        _count:{
          select:{
            children: true
          }
        }
      }
    });

    if(!parent){
      throw new Error("AGENT_INACTIVE")
    }

    const depth = parent.depth + 1;

    if (depth > MAX_DEPTH) {
      throw new Error("SUBAGENT_DEPTH_LIMIT");
    }

    if (parent._count.children >= MAX_CHILDREN) {
      throw new Error("SUBAGENT_LIMIT");
    }

    const child = await tx.agentInstance.create({
      data:{
        runId,
        parentAgentId,
        depth,
        task: task.trim(),
        status: "RUNNING"
      },
      select:{
        id: true,
        depth: true,
      }
    })

    await assertActive(tx, input);
    return child;
  })
}


export const finishSubagent = async(input: FinishSubagentInput) =>{
  const {
    runId,
    conversationId,
    parentAgentId,
    childAgentId,
    signal,
  } = input;

  signal.throwIfAborted();

  if (!runId || !conversationId || !parentAgentId || !childAgentId) {
    throw new Error("Missing subagent IDs");
  }

  return withConversationLock(conversationId, async (tx) => {
    await assertActive(tx, input);

    // remaining operations
    if (input.status === "COMPLETED") {
      const { reply } = input;

      if (reply.agentInstanceId !== childAgentId) {
        throw new Error("STALE_REPLY");
      }

      if (!reply.text.trim()) {
        throw new Error("Empty assistant reply");
      }

      const last = await tx.agentMessage.findFirst({
        where: {
          agentInstanceId: childAgentId,
        },
        orderBy: {
          sequence: "desc",
        },
        select: {
          sequence: true,
        },
      });

      if (reply.afterSequence !== (last?.sequence ?? 0)) {
        throw new Error("STALE_REPLY");
      }
    }

    const { count } = await tx.agentInstance.updateMany({
      where: {
        id: childAgentId,
        runId,
        parentAgentId,

        parentAgent: {
          runId,
          status: "RUNNING",
          finishedAt: null,
        },

        status: "RUNNING",
        finishedAt: null,
      },

      data: {
        status: input.status,
        result: input.status === "COMPLETED" ? input.reply.text : null,
        error: input.status === "FAILED" ? input.error : null,
        finishedAt: new Date(),
      },
    });

    if (count !== 1) {
      throw new Error("AGENT_INACTIVE");
    }

    if (input.status === "COMPLETED") {
      await tx.agentMessage.create({
        data: {
          agentInstanceId: childAgentId,
          sequence: input.reply.afterSequence + 1,
          role: "ASSISTANT",
          content: {
            text: input.reply.text,
          },
        },
      });
    }

  });
}