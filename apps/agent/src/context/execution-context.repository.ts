import type { Transaction } from "../infra/database/transaction.ts";
import type { ExecutionLease } from "../execution/execution.service.ts";

type ActiveLease = Omit<ExecutionLease, "leaseToken"> & { leaseToken: bigint };

export function findExecutionContext(
  tx: Transaction,
  { executionId, workerId, leaseToken }: ActiveLease,
  now: Date,
) {
  return tx.agentExecution.findFirst({
    where: {
      id: executionId,
      workerId,
      leaseToken,
      status: "RUNNING",
      leaseExpiresAt: { gt: now },
      run: {
        status: "RUNNING",
        cancelRequestedAt: null,
        activeInConversation: { isNot: null },
      },
    },
    select: {
      id: true,
      runId: true,
      conversationId: true,
      agentInstanceId: true,
      workspaceId: true,
      parentExecutionId: true,
      effectiveConfig: true,
      agentInstance: { select: { depth: true, definitionId: true } },
      task: {
        select: { id: true, title: true, instructions: true },
      },
      run: {
        select: {
          maxDepth: true,
          triggerMessage: {
            select: { id: true, conversationId: true, createdAt: true },
          },
        },
      },
    },
  });
}

export function findChildDefinitions(tx: Transaction, definitionId: string) {
  return tx.agentDefinition.findMany({
    where: {
      allowedParentDefinitions: {
        some: { id: definitionId },
      },
    },
    select: { id: true, name: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
}

export function findApprovalCheckpoint(
  tx: Transaction,
  execution: ContextExecution,
  checkpointId: string,
) {
  return tx.agentCheckpoint.findFirst({
    where: {
      id: checkpointId,
      agentInstanceId: execution.agentInstanceId,
      phase: "TOOL",
      execution: {
        runId: execution.runId,
        conversationId: execution.conversationId,
        taskId: execution.task.id,
        workspaceId: execution.workspaceId,
        parentExecutionId: null,
        status: "INTERRUPTED",
        latestCheckpointId: checkpointId,
      },
    },
    select: { id: true, state: true, workspaceRevisionId: true },
  });
}

export function findRecentMessages(
  tx: Transaction,
  conversationId: string,
  trigger: { id: string; createdAt: Date },
  limit: number,
) {
  return tx.chatMessage.findMany({
    where: {
      conversationId: conversationId,
      status: "COMPLETED",
      OR: [
        { createdAt: { lt: trigger.createdAt } },
        { createdAt: trigger.createdAt, id: { lt: trigger.id } },
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    select: { id: true, role: true, content: true },
  });
}

export function findDelegationCheckpoint(
  tx: Transaction,
  execution: ContextExecution,
  checkpointId: string,
) {
  return tx.agentCheckpoint.findFirst({
    where: {
      id: checkpointId,
      agentInstanceId: execution.agentInstanceId,
      phase: "WAITING_CHILDREN",
      execution: {
        runId: execution.runId,
        conversationId: execution.conversationId,
        taskId: execution.task.id,
        workspaceId: execution.workspaceId,
        parentExecutionId: execution.parentExecutionId,
        status: "INTERRUPTED",
        latestCheckpointId: checkpointId,
      },
    },
    select: { executionId: true, workspaceRevisionId: true, state: true },
  });
}

export function findExpectedChild(
  tx: Transaction,
  {
    childExecutionId,
    runId,
    parentExecutionId,
    parentTaskId,
    callId,
  }: {
    childExecutionId: string;
    runId: string;
    parentExecutionId: string;
    parentTaskId: string;
    callId: string;
  },
) {
  return tx.agentExecution.findFirst({
    where: {
      id: childExecutionId,
      runId: runId,
      parentExecutionId: parentExecutionId,
      task: { parentTaskId: parentTaskId, delegationKey: callId },
    },
    select: { taskId: true, agentInstanceId: true },
  });
}

export function findDelegationResult(
  tx: Transaction,
  execution: ContextExecution,
  {
    resultId,
    parentExecutionId,
    taskId,
    agentInstanceId,
  }: {
    resultId: string;
    parentExecutionId: string;
    taskId: string;
    agentInstanceId: string;
  },
) {
  return tx.agentCommunication.findFirst({
    where: {
      id: resultId,
      runId: execution.runId,
      conversationId: execution.conversationId,
      recipientAgentId: execution.agentInstanceId,
      taskId: taskId,
      senderAgentId: agentInstanceId,
      type: "RESULT",
      senderExecution: {
        taskId: taskId,
        parentExecutionId: parentExecutionId,
        status: { in: ["COMPLETED", "FAILED"] },
      },
    },
    select: {
      content: true,
      senderAgentId: true,
      senderExecution: { select: { agentInstanceId: true, status: true } },
    },
  });
}

export type ContextExecution = NonNullable<
  Awaited<ReturnType<typeof findExecutionContext>>
>;
