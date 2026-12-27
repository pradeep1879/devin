import { prisma, withConversationLock } from "@repo/db";
import type { loadAgentContextData } from "./buildAgentContext";
import { selectMessagesToCompact } from "./compactAgentContext";
import { parseAgentMessages } from "./parseAgentMessages";

type ContextData = Awaited<ReturnType<typeof loadAgentContextData>>;

type SaveAgentSummaryInput = {
  conversationId: string;
  runId: string;
  agentInstanceId: string;
  previousThroughSequence: number | null;
  summaryThroughSequence: number;
  summary: string;
  signal: AbortSignal;
};

export async function prepareAgentSummary({
  agent,
  agentMessage,
}: ContextData) {
  const batch = selectMessagesToCompact(agentMessage);

  if (!batch) return null;

  // the selector already handled any user request in these rows
  const cutoff = agent.summaryThroughSequence;

  if (!cutoff || agentMessage.some(row => row.role === "USER")) {
    return batch;
  }

  // the last request might be behind the previous cutoff
  const row = await prisma.agentMessage.findFirst({
    where: {
      agentInstanceId: agent.id,
      role: "USER",
      sequence: { lte: cutoff },
    },
    orderBy: {
      sequence: "desc",
    },
    select: {
      role: true,
      content: true,
    },
  });

  if (row) {
    const [user] = parseAgentMessages([row]);

    if (user?.role === "USER") {
      batch.userMessageToKeep = user;
    }
  }

  return batch;
}


export async function saveAgentSummary({
  conversationId,
  runId,
  agentInstanceId,
  previousThroughSequence,
  summaryThroughSequence,
  summary,
  signal,
}: SaveAgentSummaryInput): Promise<boolean> {

  signal.throwIfAborted();

  if (!conversationId || !runId || !agentInstanceId) {
    throw new Error("Missing agent summary IDs");
  }

  if(!summary.trim() ||!Number.isSafeInteger(summaryThroughSequence) ||summaryThroughSequence <= (previousThroughSequence ?? 0)
  ){
    throw new Error("INVALID_AGENT_SUMMARY");
  }

  return  withConversationLock(conversationId, async (tx) => {
    async function assertActive() {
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

    await assertActive();

    const { count } = await tx.agentInstance.updateMany({
      where: {
        id: agentInstanceId,
        runId,
        status: "RUNNING",
        finishedAt: null,

        // skip if another summary was saved while the model ran
        summaryThroughSequence: previousThroughSequence,

        messages: {
          some: {
            sequence: summaryThroughSequence,
          },
        },
      },
      data: {
        summary,
        summaryThroughSequence,
      },
    });
    await assertActive();

    return count === 1;
  });

}