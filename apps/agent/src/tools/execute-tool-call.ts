import type {
  FunctionCallOutputItem,
  OutputFunctionCallItem,
} from "@openrouter/sdk/models";
import type { Sandbox } from "e2b";

import type { createAgentMemoryStore } from "../memory/agent-memory.ts";
import {
  delegateTask,
  delegateTaskArgumentsSchema,
  DelegationRejectedError,
} from "../orchestration/delegation.service.ts";
import { bash } from "./bash.ts";
import { parseBashArguments } from "./helper.ts";
import { rememberNote, rememberNoteDefinition } from "./remember-note.ts";
import {
  checkToolPermission,
  type ToolPermissionDecision,
} from "./tool-permission.ts";
import type { createToolRegistry } from "./tool-registry.ts";

type PendingToolApproval = Extract<
  ToolPermissionDecision,
  { status: "approval_required" }
>;

type ApprovedToolCall = Pick<PendingToolApproval, "scope" | "requestedCommand"> & {
  callId: string;
};

export type ToolCallResult =
  | FunctionCallOutputItem
  | { type: "waiting_for_child"; childExecutionId: string }
  | {
      type: "approval_required";
      callId: string;
      decision: PendingToolApproval;
    };

export async function executeToolCall(input: {
  toolCall: OutputFunctionCallItem;
  registry: ReturnType<typeof createToolRegistry>;
  workspace?: { sandbox: Sandbox; workingDirectory: string };
  memory: ReturnType<typeof createAgentMemoryStore>;
  lease: { executionId: string; workerId: string; leaseToken: string };
  signal: AbortSignal;
  approvedCall?: ApprovedToolCall;
}): Promise<ToolCallResult> {
  const { toolCall, registry, workspace, memory, lease, signal, approvedCall } =
    input;

  signal.throwIfAborted();

  if (
    !toolCall.callId.trim() ||
    (toolCall.status && toolCall.status !== "completed")
  ) {
    throw new Error("Cannot execute an incomplete tool call");
  }

  // keep the original id so the model can match the result.
  const toolOutput = (value: object): FunctionCallOutputItem => ({
    type: "function_call_output",
    callId: toolCall.callId,
    output: JSON.stringify(value),
  });

  if (!registry.has(toolCall.name)) {
    return toolOutput({
      status: "blocked",
      reason: "Tool is unavailable for this run.",
    });
  }

  if (toolCall.name === rememberNoteDefinition.name) {
    return toolOutput(await rememberNote(toolCall.arguments, memory, signal));
  }

  if (toolCall.name === "delegate_task") {
    let args: unknown;
    try {
      args = JSON.parse(toolCall.arguments);
    } catch {
      return toolOutput({ status: "invalid_arguments", reason: "Expected a JSON object." });
    }

    const parsed = delegateTaskArgumentsSchema.safeParse(args);
    if (!parsed.success) {
      return toolOutput({
        status: "invalid_arguments",
        reason: "Provide a child definition ID, a title, and instructions.",
      });
    }

    try {
      const child = await delegateTask({
        ...parsed.data,
        parentExecutionId: lease.executionId,
        workerId: lease.workerId,
        leaseToken: lease.leaseToken,
        delegationKey: toolCall.callId,
      });
      signal.throwIfAborted();

      // the worker can queue the child after it saves the parent's draft.
      return { type: "waiting_for_child", childExecutionId: child.executionId };
    } catch (error) {
      if (error instanceof DelegationRejectedError) {
        return toolOutput({ status: "blocked", reason: error.message });
      }

      throw error;
    }
  }

  if (toolCall.name !== "bash" || !workspace) {
    return toolOutput({ status: "blocked", reason: "Bash requires a prepared workspace." });
  }

  let command: string;
  try {
    command = parseBashArguments(toolCall.arguments);
  } catch {
    return toolOutput({
      status: "invalid_arguments",
      reason: "Bash expects arguments with a command string.",
    });
  }

  // the saved approval only covers this id and this command.
  if (
    approvedCall &&
    (approvedCall.callId !== toolCall.callId ||
      approvedCall.requestedCommand !== command.trim())
  ) {
    throw new Error("Approval does not match this tool call");
  }

  const decision = checkToolPermission({
    registry,
    toolName: toolCall.name,
    command,
  });

  if (decision.status === "blocked") {
    return toolOutput(decision);
  }

  // pause if we're missing approval for the current scope.
  if (
    decision.status === "approval_required" &&
    approvedCall?.scope !== decision.scope
  ) {
    return { type: "approval_required", callId: toolCall.callId, decision };
  }

  const commandToRun =
    decision.status === "allowed" ? decision.command : decision.requestedCommand;

  // keep the actual bash input tied to what the user saw.
  if (approvedCall && commandToRun !== approvedCall.requestedCommand) {
    throw new Error("Approved command differs from the command selected by policy");
  }

  const result = await bash({
    ...workspace,
    decision: { status: "allowed", command: commandToRun },
    signal,
  });
  signal.throwIfAborted();

  return toolOutput(result);
}
