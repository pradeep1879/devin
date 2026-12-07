import type {
  FunctionCallOutputItem,
  OutputFunctionCallItem,
} from "@openrouter/sdk/models";
import type { Sandbox } from "e2b";

import { bash } from "./bash.ts";
import { parseBashArguments } from "./helper.ts";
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
  | {
      type: "approval_required";
      callId: string;
      decision: PendingToolApproval;
    };

export async function executeToolCall(input: {
  toolCall: OutputFunctionCallItem;
  registry: ReturnType<typeof createToolRegistry>;
  sandbox: Sandbox;
  workingDirectory: string;
  signal: AbortSignal;
  approvedCall?: ApprovedToolCall;
}): Promise<ToolCallResult> {
  const { toolCall, registry, sandbox, workingDirectory, signal, approvedCall } =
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

  if (toolCall.name !== "bash" || !registry.has(toolCall.name)) {
    return toolOutput({
      status: "blocked",
      reason: "Tool is unavailable for this run.",
    });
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
    sandbox,
    workingDirectory,
    decision: { status: "allowed", command: commandToRun },
    signal,
  });
  signal.throwIfAborted();

  return toolOutput(result);
}