import { executionContextSchema } from "./execution-context.validation.ts";
import { z } from "zod";
import {
  approvalCheckpointStateSchema,
  renewExecutionLeaseSchema,
  workspaceStartSchema,
} from "@repo/db/execution-contracts";
import { prisma } from "@repo/db";
import { databaseNow } from "../execution/execution-lock.repository.ts";
import { loadAgentMemory } from "../memory/agent-memory.service.ts";
import { loadDelegationResumeContext } from "./delegation-context.service.ts";
import {
  findApprovalCheckpoint,
  findChildDefinitions,
  findExecutionContext,
  findRecentMessages,
} from "./execution-context.repository.ts";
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
  workspaceStart: workspaceStartSchema.optional(),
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
    throw new Error(
      parsed.error.issues[0]?.message ?? "Invalid execution context request",
    );
  }

  const lease = parsed.data;

  const context = await prisma.$transaction(
    async (tx) => {
      const now = await databaseNow(tx);

      const execution = await findExecutionContext(tx, lease, now);

      if (!execution) {
        throw new Error("Execution lease is no longer active");
      }

      const config = pinnedConfigSchema
        .extend({
          resumeFromDelegationCheckpointId: z.uuid().optional(),
          delegationResultId: z.uuid().optional(),
        })
        .safeParse(execution.effectiveConfig);

      if (!config.success) {
        throw new Error("Execution has an invalid pinned configuration");
      }

      const {
        resumeFromCheckpointId,
        resumeFromDelegationCheckpointId,
        delegationResultId,
        workspaceStart,
      } = config.data;
      const isChild = execution.parentExecutionId !== null;
      if (
        isChild &&
        (execution.workspaceId !== null ||
          workspaceStart ||
          resumeFromCheckpointId ||
          config.data.allowedTools.length > 0)
      ) {
        throw new Error(
          "The child execution must use the read-only configuration",
        );
      }

      const canDelegate =
        config.data.canDelegate &&
        execution.agentInstance.depth < Math.min(4, execution.run.maxDepth);
      const childDefinitions = canDelegate
        ? await findChildDefinitions(tx, execution.agentInstance.definitionId)
        : [];

      const context = {
        executionId: execution.id,
        runId: execution.runId,
        conversationId: execution.conversationId,
        agentInstanceId: execution.agentInstanceId,
        task: execution.task,
        config: {
          ...config.data,
          canDelegate,
          childDefinitions,
        },
      };

      const trigger = execution.run.triggerMessage;
      if (!isChild && trigger.conversationId !== execution.conversationId) {
        throw new Error("The trigger message belongs to another conversation");
      }

      if (resumeFromDelegationCheckpointId || delegationResultId) {
        if (
          !resumeFromDelegationCheckpointId ||
          !delegationResultId ||
          resumeFromCheckpointId
        ) {
          throw new Error("Execution has an invalid delegation continuation");
        }

        // the child result answers a pending call in the saved transcript.
        const continuation = await loadDelegationResumeContext(tx, execution, {
          resumeFromDelegationCheckpointId,
          delegationResultId,
          workspaceStart,
        });

        return { ...context, ...continuation };
      }

      if (isChild) {
        // the task already has the context the parent chose to share.
        return {
          ...context,
          mode: "fresh" as const,
          history: [],
          memory: await loadAgentMemory(tx, {
            agentInstanceId: execution.agentInstanceId,
            now: now,
          }),
        };
      }

      if (resumeFromCheckpointId) {
        if (
          !execution.workspaceId ||
          !workspaceStart ||
          !config.data.allowedTools.includes("bash")
        ) {
          throw new Error("Execution cannot resume an approved Bash call");
        }

        // only load the checkpoint from the previous attempt for this task.
        const checkpoint = await findApprovalCheckpoint(
          tx,
          execution,
          resumeFromCheckpointId,
        );

        if (!checkpoint) {
          throw new Error("Resume checkpoint is unavailable");
        }

        const saved = approvalCheckpointStateSchema.safeParse(checkpoint.state);
        if (!saved.success) {
          throw new Error("Resume checkpoint is invalid");
        }

        const { approval, transcript, workspaceStart: savedStart } = saved.data;

        if (
          approval.status !== "APPROVED" ||
          approval.resumeExecutionId !== execution.id ||
          checkpoint.workspaceRevisionId !== workspaceStart.revisionId ||
          savedStart.revisionId !== workspaceStart.revisionId ||
          savedStart.commitSha !== workspaceStart.commitSha
        ) {
          throw new Error("Approval does not match this execution and draft");
        }

        const calls = transcript.filter(
          (item) =>
            item.type === "function_call" && item.callId === approval.callId,
        );
        const toolCall = approvedBashCallSchema.safeParse(calls[0]);

        if (
          calls.length !== 1 ||
          !toolCall.success ||
          transcript.some(
            (item) =>
              item.type === "function_call_output" &&
              item.callId === approval.callId,
          )
        ) {
          throw new Error("Approved tool call is no longer pending");
        }

        let args: unknown;
        try {
          args = JSON.parse(toolCall.data.arguments);
        } catch {
          throw new Error("Approved tool arguments are invalid");
        }

        const command = approvedBashArgumentsSchema.safeParse(args);
        if (
          !command.success ||
          command.data.command !== approval.requestedCommand
        ) {
          throw new Error("Saved command differs from the approved command");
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

      // the main agent's task already includes the current user message.
      const messages = await findRecentMessages(
        tx,
        execution.conversationId,
        trigger,
        MAX_HISTORY_MESSAGES,
      );

      const history: Array<{
        id: string;
        role: "user" | "assistant";
        text: string;
      }> = [];
      let remainingChars = MAX_HISTORY_CHARS;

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
        now: now,
      });

      return {
        ...context,
        mode: "fresh" as const,
        history: history.reverse(),
        memory,
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
  return executionContextSchema.parse(context);
}
