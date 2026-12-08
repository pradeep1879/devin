import type { Transaction } from "../infra/database/transaction.ts";

type RunOutcome =
  | { status: "COMPLETED"; finalMessageId: string }
  | { status: "FAILED"; errorCode: string; errorMessage: string };

export async function releaseConversationAndRecordOutcome(
  tx: Transaction,
  {
    conversationId,
    runId,
    executionId,
    agentInstanceId,
    payload,
  }: {
    conversationId: string;
    runId: string;
    executionId: string;
    agentInstanceId: string;
    payload: RunOutcome;
  },
) {
  const { nextEventSequence } = await tx.conversation.update({
    where: { id: conversationId, activeRunId: runId },
    data: { activeRunId: null, nextEventSequence: { increment: 1 } },
    select: { nextEventSequence: true },
  });

  const type = payload.status === "COMPLETED" ? "run.completed" : "run.failed";
  await tx.runEvent.create({
    data: {
      conversationId,
      runId,
      executionId,
      agentInstanceId,
      sequence: nextEventSequence - 1n,
      sourceEventId: `${type}:${runId}`,
      type,
      visibility: "USER",
      payload,
    },
  });
}
