import { z } from "zod";

import { prisma } from "../../infra/database/client.ts";
import { ApiError } from "../../shared/errors/application-error.ts";
import { approvalCheckpointStateSchema } from "./execution-approval.service.ts";
import { renewExecutionLeaseSchema } from "./execution.validation.ts";
import { loadAgentMemory } from "./agent-memory.service.ts";

const MAX_HISTORY_MESSAGES = 20;
const MAX_HISTORY_CHARS = 24_000;

const pinnedConfigSchema = z.object({
  definitionId: z.string().uuid(),
  definitionVersion: z.number().int(),
  model: z.string().min(1),
  systemPrompt: z.string().min(1),
  allowedTools: z.array(z.string()),
  canDelegate: z.boolean(),
  resumeFromCheckpointId: z.string().uuid().optional(),
  budgets: z.object({
    maxDurationMs: z.number().int().positive(),
    maxTokens: z.string().regex(/^[1-9]\d*$/),
    maxCost: z.string().min(1),
    maxAgentCount: z.number().int().positive(),
    maxDepth: z.number().int().min(0).max(4),
  }),
  workspaceStart: z.object({
    commitSha: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/),
    revisionId: z.string().uuid().nullable(),
  }).optional(),
});

const textMessageSchema = z.object({
  type: z.literal("text"),
  text: z.string().min(1),
});

const approvedBashCallSchema = z.object({
  type: z.literal("function_call"),
  name: z.literal("bash"),
  callId: z.string().min(1),
  arguments: z.string(),
  id: z.string().optional(),
  status: z.literal("completed").optional(),
});

const approvedBashArgumentsSchema = z.object({
  command: z.string().trim().min(1),
});



export async function loadExecutionContext(
  input: z.input<typeof renewExecutionLeaseSchema>,
) {
  const parsed = renewExecutionLeaseSchema.safeParse(input);

  if (!parsed.success) {
    throw new ApiError(
      400,
      parsed.error.issues[0]?.message ?? "Invalid execution context request",
    );
  }

  const { executionId, workerId, leaseToken } = parsed.data;

  // read the lease and the chat from the same snapshot.
  return prisma.$transaction(async (tx) => {
    // use postgres time so this agrees with the heartbeat.
    const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`
      SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
    `;

    if (!clock) {
      throw new Error("Could not read the database clock");
    }

    const execution = await tx.agentExecution.findFirst({
      where: {
        id: executionId,
        workerId,
        leaseToken,
        status: "RUNNING",
        leaseExpiresAt: { gt: clock.now },
        parentExecutionId: null,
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
        effectiveConfig: true,
        task: {
          select: { id: true, title: true, instructions: true },
        },
        run: {
          select: {
            triggerMessage: {
              select: { id: true, conversationId: true, createdAt: true },
            },
          },
        },
      },
    });

    if (!execution) {
      throw new ApiError(409, "Execution lease is no longer active");
    }

    // use the settings saved when this run was queued.
    const config = pinnedConfigSchema.safeParse(execution.effectiveConfig);
    if (!config.success) {
      throw new ApiError(409, "Execution has an invalid pinned configuration");
    }

    const trigger = execution.run.triggerMessage;
    if (trigger.conversationId !== execution.conversationId) {
      throw new ApiError(409, "The trigger message belongs to another conversation");
    }

    const context = {
      executionId: execution.id,
      runId: execution.runId,
      conversationId: execution.conversationId,
      agentInstanceId: execution.agentInstanceId,
      task: execution.task,
      config: config.data,
    };

    const { resumeFromCheckpointId, workspaceStart } = config.data;

    if (resumeFromCheckpointId) {
      if (!execution.workspaceId || !workspaceStart || !config.data.allowedTools.includes("bash")) {
        throw new ApiError(409, "Execution cannot resume an approved Bash call");
      }

      // only load the checkpoint from the previous attempt for this task.
      const checkpoint = await tx.agentCheckpoint.findFirst({
        where: {
          id: resumeFromCheckpointId,
          agentInstanceId: execution.agentInstanceId,
          phase: "TOOL",
          execution: {
            runId: execution.runId,
            conversationId: execution.conversationId,
            taskId: execution.task.id,
            workspaceId: execution.workspaceId,
            parentExecutionId: null,
            status: "INTERRUPTED",
            latestCheckpointId: resumeFromCheckpointId,
          },
        },
        select: { id: true, state: true, workspaceRevisionId: true },
      });

      if (!checkpoint) throw new ApiError(409, "Resume checkpoint is unavailable");

      const saved = approvalCheckpointStateSchema.safeParse(checkpoint.state);
      if (!saved.success) throw new ApiError(409, "Resume checkpoint is invalid");

      const { approval, transcript, workspaceStart: savedStart } = saved.data;

      // the approval can resume only this attempt and this draft.
      if (
        approval.status !== "APPROVED" ||
        approval.resumeExecutionId !== execution.id ||
        checkpoint.workspaceRevisionId !== workspaceStart.revisionId ||
        savedStart.revisionId !== workspaceStart.revisionId ||
        savedStart.commitSha !== workspaceStart.commitSha
      ) {
        throw new ApiError(409, "Approval does not match this execution and draft");
      }

      const calls = transcript.filter(
        (item) => item.type === "function_call" && item.callId === approval.callId,
      );
      const toolCall = approvedBashCallSchema.safeParse(calls[0]);
      if (
        calls.length !== 1 ||
        !toolCall.success ||
        transcript.some(
          (item) => item.type === "function_call_output" && item.callId === approval.callId,
        )
      ) {
        throw new ApiError(409, "Approved tool call is no longer pending");
      }

      let args: unknown;
      try {
        args = JSON.parse(toolCall.data.arguments);
      } catch {
        throw new ApiError(409, "Approved tool arguments are invalid");
      }

      const command = approvedBashArgumentsSchema.safeParse(args);
      if (!command.success || command.data.command !== approval.requestedCommand) {
        throw new ApiError(409, "Saved command differs from the approved command");
      }

      return {
        ...context,
        mode: "resume" as const,
        resume: {
          approvalId: checkpoint.id,
          scope: approval.scope,
          requestedCommand: approval.requestedCommand,
          toolCall: toolCall.data,
          transcript,
        },
      };
    }

    // the task already has the trigger text. keep only earlier messages here.
    const messages = await tx.chatMessage.findMany({
      where: {
        conversationId: execution.conversationId,
        status: "COMPLETED",
        OR: [
          { createdAt: { lt: trigger.createdAt } },
          // use the id to break ties when timestamps match.
          { createdAt: trigger.createdAt, id: { lt: trigger.id } },
        ],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: MAX_HISTORY_MESSAGES,
      select: { id: true, role: true, content: true },
    });

    const history: Array<{
      id: string;
      role: "user" | "assistant";
      text: string;
    }> = [];
    let remainingChars = MAX_HISTORY_CHARS;

    // keep the newest whole messages that fit.
    for (const message of messages) {
      const content = textMessageSchema.safeParse(message.content);
      if (!content.success) continue;

      const { text } = content.data;
      if (text.length > remainingChars) break;

      history.push({
        id: message.id,
        role: message.role === "USER" ? "user" : "assistant",
        text,
      });
      remainingChars -= text.length;
    }

    const memory = await loadAgentMemory(tx, {
      agentInstanceId: execution.agentInstanceId,
      now: clock.now,
    });

    return {
      ...context,
      mode: "fresh" as const,
      history: history.reverse(),
      memory,
    };
  }, { isolationLevel: "RepeatableRead" });
}
