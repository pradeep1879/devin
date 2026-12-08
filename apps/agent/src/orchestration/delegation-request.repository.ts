import { prisma } from "@repo/db";
import { z } from "zod";

import {
  databaseNow,
  lockExecution,
  lockExecutionConversation,
} from "../execution/execution-lock.repository.ts";
import { DelegationRejectedError } from "./delegation-error.ts";
import type { DelegationRequest } from "./delegation.service.ts";

export function stageChildExecution(job: DelegationRequest) {
  return prisma.$transaction(async (tx) => {
    // use the conversation lock to serialize delegation and run completion.
    const conversation = await lockExecutionConversation(
      tx,
      job.parentExecutionId,
    );
    if (!conversation?.activeRunId)
      throw new Error("Parent run is no longer active");

    await lockExecution(tx, job.parentExecutionId);
    const now = await databaseNow(tx);

    const parent = await tx.agentExecution.findFirst({
      where: {
        id: job.parentExecutionId,
        runId: conversation.activeRunId,
        workerId: job.workerId,
        leaseToken: job.leaseToken,
        status: "RUNNING",
        leaseExpiresAt: { gt: now },
        run: { status: "RUNNING", cancelRequestedAt: null },
        task: { status: "RUNNING" },
        agentInstance: { status: "ACTIVE" },
      },
      select: {
        taskId: true,
        conversationId: true,
        runId: true,
        agentInstanceId: true,
        effectiveConfig: true,
        agentInstance: { select: { depth: true, definitionId: true } },
        run: {
          select: {
            maxDepth: true,
            maxAgentCount: true,
            maxDurationMs: true,
            maxTokens: true,
            maxCost: true,
          },
        },
      },
    });
    if (!parent) throw new Error("Parent execution lease is no longer active");

    if (
      !z
        .object({ canDelegate: z.literal(true) })
        .safeParse(parent.effectiveConfig).success
    ) {
      throw new DelegationRejectedError("This agent cannot delegate.");
    }

    const existing = await tx.agentTask.findUnique({
      where: {
        runId_createdByAgentId_delegationKey: {
          runId: parent.runId,
          createdByAgentId: parent.agentInstanceId,
          delegationKey: job.delegationKey,
        },
      },
      include: {
        assignedAgent: { select: { id: true, definitionId: true } },
        executions: {
          where: { attemptNumber: 1 },
          select: { id: true },
          take: 1,
        },
      },
    });

    if (existing) {
      // return the same child if this delegation is retried.
      const child = existing.assignedAgent;
      const execution = existing.executions[0];
      if (
        !child ||
        !execution ||
        child.definitionId !== job.childDefinitionId ||
        existing.parentTaskId !== parent.taskId ||
        existing.title !== job.title ||
        existing.instructions !== job.instructions
      ) {
        throw new Error("Delegation key already belongs to a different task");
      }
      return {
        agentInstanceId: child.id,
        taskId: existing.id,
        executionId: execution.id,
        replayed: true,
      };
    }

    const depth = parent.agentInstance.depth + 1;
    const maxDepth = Math.min(4, parent.run.maxDepth);
    if (depth > maxDepth) {
      throw new DelegationRejectedError("Delegation depth limit reached.");
    }

    const agents = await tx.agentExecution.groupBy({
      by: ["agentInstanceId"],
      where: { runId: parent.runId },
    });
    if (agents.length >= parent.run.maxAgentCount) {
      throw new DelegationRejectedError("Run agent limit reached.");
    }

    const definition = await tx.agentDefinition.findFirst({
      where: {
        id: job.childDefinitionId,
        allowedParentDefinitions: {
          some: { id: parent.agentInstance.definitionId },
        },
      },
      select: {
        id: true,
        name: true,
        version: true,
        model: true,
        systemPrompt: true,
        canDelegate: true,
      },
    });
    if (!definition) {
      throw new DelegationRejectedError(
        "This child agent is unavailable for this parent.",
      );
    }

    const child = await tx.agentInstance.create({
      data: {
        conversationId: parent.conversationId,
        definitionId: definition.id,
        parentAgentId: parent.agentInstanceId,
        role: "SUBAGENT",
        name: definition.name,
        purpose: job.title,
        depth,
      },
      select: { id: true },
    });

    const task = await tx.agentTask.create({
      data: {
        conversationId: parent.conversationId,
        runId: parent.runId,
        parentTaskId: parent.taskId,
        createdByAgentId: parent.agentInstanceId,
        assignedAgentId: child.id,
        delegationKey: job.delegationKey,
        title: job.title,
        instructions: job.instructions,
        status: "PENDING",
      },
      select: { id: true },
    });

    const execution = await tx.agentExecution.create({
      data: {
        conversationId: parent.conversationId,
        runId: parent.runId,
        taskId: task.id,
        agentInstanceId: child.id,
        parentExecutionId: job.parentExecutionId,
        workspaceId: null,
        effectiveConfig: {
          definitionId: definition.id,
          definitionVersion: definition.version,
          model: definition.model,
          systemPrompt: definition.systemPrompt,
          allowedTools: [],
          canDelegate: definition.canDelegate && depth < maxDepth,
          budgets: {
            ...parent.run,
            maxTokens: parent.run.maxTokens.toString(),
            maxCost: parent.run.maxCost.toString(),
          },
        },
      },
      select: { id: true },
    });

    return {
      agentInstanceId: child.id,
      taskId: task.id,
      executionId: execution.id,
      replayed: false,
    };
  });
}
