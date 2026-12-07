import { prisma } from "../../infra/database/client.ts";
import { ApiError } from "../../shared/errors/application-error.ts";
import { approvalCheckpointStateSchema } from "../agent-run/execution-approval.service.ts";
import {
  getRunConfiguration,
  resolveExecutionStartRevision,
  resolveRunBudgets,
} from "./run.policy.ts";
import { runSelect, serializeRun } from "./run.repository.ts";
import type { RunConfiguration, SubmitMessageInput } from "./run.types.ts";

type RunDatabase = Pick<typeof prisma, "$transaction" | "agentRun">;

const approvalSummarySchema = approvalCheckpointStateSchema.pick({
  schemaVersion: true,
  approval: true,
});

export const messageSelect = {
  id: true,
  conversationId: true,
  runId: true,
  role: true,
  content: true,
  status: true,
  clientMessageId: true,
  createdAt: true,
  updatedAt: true,
} as const;

export async function getRun(
  userId: string,
  runId: string,
  database: Pick<typeof prisma, "agentRun"> = prisma,
) {
  const run = await database.agentRun.findFirst({
    where: { id: runId, project: { userId } },
    select: {
      ...runSelect,
      _count: { select: { tasks: true, executions: true, artifacts: true } },
      executions: {
        where: { parentExecutionId: null },
        orderBy: { attemptNumber: "desc" },
        take: 1,
        select: {
          id: true,
          status: true,
          phase: true,
          attemptNumber: true,
          startedAt: true,
          finishedAt: true,
          latestCheckpoint: {
            select: { id: true, executionId: true, phase: true, state: true },
          },
        },
      },
    },
  });

  if (!run) {
    throw new ApiError(404, "Run not found");
  }

  const { executions: [latest], _count, ...metadata } = run;
  const summary = { ...serializeRun(metadata), counts: _count };
  if (!latest) return { ...summary, execution: null, pendingApproval: null };

  const { latestCheckpoint, ...execution } = latest;
  let pendingApproval = null;

  if (
    metadata.status === "WAITING" &&
    metadata.waitingReason === "USER_INPUT" &&
    metadata.cancelRequestedAt === null &&
    execution.status === "WAITING" &&
    latestCheckpoint?.executionId === execution.id &&
    latestCheckpoint.phase === "TOOL"
  ) {
    const saved = approvalSummarySchema.safeParse(latestCheckpoint.state);
    if (saved.success && saved.data.approval.status === "PENDING") {
      const { scope, requestedCommand, reason } = saved.data.approval;
      pendingApproval = { approvalId: latestCheckpoint.id, scope, requestedCommand, reason };
    }
  }

  return {
    ...summary,
    execution,
    pendingApproval,
  };
}

function containsSameText(content: unknown, text: string) {
  return (
    content !== null &&
    typeof content === "object" &&
    "type" in content &&
    content.type === "text" &&
    "text" in content &&
    content.text === text
  );
}

export async function createRunForMessage(
  userId: string,
  conversationId: string,
  input: SubmitMessageInput,
  database: RunDatabase = prisma,
  configuration?: RunConfiguration,
) {
  return database.$transaction(
    async (tx) => {
      // bind parameters and lock only the owned conversation. Concurrent submissions
      // serialize before checking idempotency, active runs, or bootstrapping resources.
      const owned = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT c."id"
      FROM "Conversation" AS c
      INNER JOIN "Project" AS p ON p."id" = c."projectId"
      WHERE c."id" = ${conversationId} AND p."userId" = ${userId}
      FOR UPDATE OF c
    `;
      if (owned.length === 0) {
        throw new ApiError(404, "Conversation not found");
      }

      // a retry succeeds even if its original run is still active or the chat is archived.
      const existing = await tx.chatMessage.findUnique({
        where: {
          conversationId_clientMessageId: {
            conversationId,
            clientMessageId: input.clientMessageId,
          },
        },
        select: {
          ...messageSelect,
          triggeredRun: {
            select: {
              ...runSelect,
              executions: {
                where: { parentExecutionId: null },
                orderBy: { attemptNumber: "asc" },
                take: 1,
                select: { id: true },
              },
            },
          },
        },
      });

      if (existing) {
        if (
          existing.role !== "USER" ||
          !containsSameText(existing.content, input.text)
        ) {
          throw new ApiError(
            409,
            "Client message ID was already used for different content",
          );
        }
        const { triggeredRun, ...message } = existing;
        const executionId = triggeredRun?.executions[0]?.id;
        if (!triggeredRun || !executionId) {
          throw new ApiError(
            409,
            "The existing message has no complete run submission",
          );
        }
        const { executions: _executions, ...run } = triggeredRun;
        return { message, run: serializeRun(run), executionId, replayed: true };
      }

      const conversation = await tx.conversation.findFirst({
        where: { id: conversationId, project: { userId } },
        select: {
          id: true,
          projectId: true,
          status: true,
          project: { select: { archivedAt: true, source: true } },
        },
      });
      if (!conversation) {
        throw new ApiError(404, "Conversation not found");
      }
      if (
        conversation.status === "ARCHIVED" ||
        conversation.project.archivedAt
      ) {
        throw new ApiError(
          409,
          "Cannot submit messages to an archived conversation or project",
        );
      }

      const activeRun = await tx.agentRun.findFirst({
        where: {
          conversationId,
          status: { in: ["QUEUED", "STARTING", "RUNNING", "WAITING"] },
        },
        select: { id: true },
      });
      if (activeRun) {
        throw new ApiError(409, "This conversation already has an active run");
      }

      const config = configuration ?? getRunConfiguration();
      let mainAgent = await tx.agentInstance.findFirst({
        where: { conversationId, role: "MAIN" },
        include: { definition: true },
      });
      const definition =
        mainAgent?.definition ??
        (config.mainAgentDefinitionId
          ? await tx.agentDefinition.findUnique({
              where: { id: config.mainAgentDefinitionId },
            })
          : await tx.agentDefinition.findFirst({
              where: { name: "main" },
              orderBy: { version: "desc" },
            }));
      if (
        !definition ||
        !definition.model.trim() ||
        !definition.systemPrompt.trim()
      ) {
        throw new ApiError(
          503,
          "Configure a main agent definition before submitting messages",
        );
      }
      if (
        mainAgent &&
        (mainAgent.status === "RETIRED" ||
          mainAgent.depth !== 0 ||
          mainAgent.parentAgentId !== null)
      ) {
        throw new ApiError(
          409,
          "The conversation's main agent is not available",
        );
      }
      const budgets = resolveRunBudgets(
        definition.defaultBudgets,
        config.budgets,
      );

      if (!mainAgent) {
        mainAgent = await tx.agentInstance.create({
          data: {
            conversationId,
            definitionId: definition.id,
            role: "MAIN",
            name: "Main agent",
            purpose:
              "Orchestrate the conversation and delegate development tasks",
            depth: 0,
          },
          include: { definition: true },
        });
      }

      const workspaceSelect = {
        id: true,
        ownerAgentId: true,
        baseCommitSha: true,
        currentRevisionId: true,
        currentRevision: {
          select: {
            workspaceId: true,
            commitSha: true,
          },
        },
      } as const;
      const usesGitWorkspace = conversation.project.source === "GITHUB";

      let workspace = await tx.workspace.findFirst({
        where: { conversationId, kind: "PRIMARY" },
        select: workspaceSelect,
      });
      if (!workspace) {
        // github chats get their workspace and branch when the chat is created.
        if (usesGitWorkspace) {
          throw new ApiError(409, "This conversation has no initialized Git workspace");
        }

        workspace = await tx.workspace.create({
          data: { conversationId, ownerAgentId: mainAgent.id, kind: "PRIMARY" },
          select: workspaceSelect,
        });
      }

      const workspaceStart = usesGitWorkspace
        ? resolveExecutionStartRevision(workspace)
        : null;

      // the chat can have a workspace before it has a main agent.
      if (workspace.ownerAgentId === null) {
        await tx.workspace.update({
          where: { id: workspace.id },
          data: { ownerAgentId: mainAgent.id },
        });
      }

      const message = await tx.chatMessage.create({
        data: {
          conversationId,
          role: "USER",
          status: "COMPLETED",
          clientMessageId: input.clientMessageId,
          content: { type: "text", text: input.text },
        },
        select: messageSelect,
      });
      const run = await tx.agentRun.create({
        data: {
          projectId: conversation.projectId,
          conversationId,
          task: input.text,
          triggerMessageId: message.id,
          ...budgets,
        },
        select: runSelect,
      });
      const task = await tx.agentTask.create({
        data: {
          conversationId,
          runId: run.id,
          assignedAgentId: mainAgent.id,
          createdByAgentId: mainAgent.id,
          title: input.text.slice(0, 200),
          instructions: input.text,
          delegationKey: "root",
          status: "READY",
        },
        select: { id: true },
      });
      const execution = await tx.agentExecution.create({
        data: {
          conversationId,
          runId: run.id,
          taskId: task.id,
          agentInstanceId: mainAgent.id,
          workspaceId: workspace.id,
          effectiveConfig: {
            definitionId: definition.id,
            definitionVersion: definition.version,
            model: definition.model,
            systemPrompt: definition.systemPrompt,
            allowedTools: definition.allowedTools,
            canDelegate: definition.canDelegate,
            budgets: { ...budgets, maxTokens: budgets.maxTokens.toString() },
            // keep the starting commit so the worker restores the right code.
            ...(workspaceStart ? { workspaceStart } : {}),
          },
        },
        select: { id: true },
      });
      const linkedMessage = await tx.chatMessage.update({
        where: { id: message.id },
        data: { runId: run.id },
        select: messageSelect,
      });
      const cursor = await tx.conversation.update({
        where: { id: conversationId },
        data: { activeRunId: run.id, nextEventSequence: { increment: 1 } },
        select: { nextEventSequence: true },
      });
      await tx.runEvent.create({
        data: {
          conversationId,
          runId: run.id,
          agentInstanceId: mainAgent.id,
          executionId: execution.id,
          sequence: cursor.nextEventSequence - 1n,
          sourceEventId: `run.queued:${run.id}`,
          type: "run.queued",
          visibility: "USER",
          payload: {
            messageId: message.id,
            runId: run.id,
            executionId: execution.id,
            status: "QUEUED",
          },
        },
      });
      await tx.outboxEvent.create({
        data: {
          type: "agent.execution.requested",
          aggregateId: execution.id,
          deduplicationKey: `agent-execution:${execution.id}`,
          payload: { version: 1, executionId: execution.id },
        },
      });

      return {
        message: linkedMessage,
        run: serializeRun(run),
        executionId: execution.id,
        replayed: false,
      };
    },
    { isolationLevel: "ReadCommitted", maxWait: 5000, timeout: 15000 },
  );
}
