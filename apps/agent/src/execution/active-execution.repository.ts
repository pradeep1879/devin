import type { Transaction } from "../infra/database/transaction.ts";
import {
  databaseNow,
  lockExecution,
  lockExecutionConversation,
} from "./execution-lock.repository.ts";

export async function lockActiveExecution(
  tx: Transaction,
  {
    executionId,
    workerId,
    leaseToken,
  }: { executionId: string; workerId: string; leaseToken: bigint },
) {
  // use the same lock order as completion so the run can't end mid-write.
  const conversation = await lockExecutionConversation(tx, executionId);

  if (!conversation?.activeRunId) {
    throw new Error("Execution no longer belongs to an active run");
  }

  await lockExecution(tx, executionId);

  // waiting for a lock can use up the lease, so read the clock here.
  const now = await databaseNow(tx);

  const execution = await tx.agentExecution.findFirst({
    where: {
      id: executionId,
      runId: conversation.activeRunId,
      workerId,
      leaseToken,
      status: "RUNNING",
      leaseExpiresAt: { gt: now },
      run: { status: "RUNNING", cancelRequestedAt: null },
    },
    select: { agentInstanceId: true, runId: true },
  });

  if (!execution) {
    throw new Error("Execution lease is no longer active");
  }

  return { ...execution, now };
}
