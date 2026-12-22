import { z } from "zod";
import type { ToolCall } from "../agent-loop/message.types";
import type { PendingToolCall } from "./appendToolCall";

type ParseToolCallResult =
  | {
      success: true;
      data: ToolCall;
    }
  | {
      success: false;
      error:  | "UNKNOWN_TOOL"  | "SUBAGENT_DISABLED"  | "INVALID_JSON"  | "INVALID_ARGUMENTS";
    };

const bashArgumentsSchema = z.strictObject({
  command: z.string().min(1),
});

const subagentArgumentsSchema = z.strictObject({
  task: z.string().min(1),
});

export function parseToolCall(
  call: PendingToolCall,
  allowSubagents: boolean,
): ParseToolCallResult {

  // reject unsupported tools
  if (call.name !== "bash" && call.name !== "subagent") {
    return {
      success: false,
      error: "UNKNOWN_TOOL",
    };
  }

  // check whether this agent can create subagents
  if (call.name === "subagent" && !allowSubagents) {
    return {
      success: false,
      error: "SUBAGENT_DISABLED",
    };
  }

  // parse JSON arguments
  let args: unknown;

  try {
    args = JSON.parse(call.arguments);
  } catch {
    return {
      success: false,
      error: "INVALID_JSON",
    };
  }

  // validate Bash arguments
  if (call.name === "bash") {
    const result = bashArgumentsSchema.safeParse(args);

    if (!result.success) {
      return {
        success: false,
        error: "INVALID_ARGUMENTS",
      };
    }

    return {
      success: true,
      data: {
        callId: call.id,
        name: "bash",
        arguments: result.data,
      },
    };
  }

  // validate subagent arguments
  const result = subagentArgumentsSchema.safeParse(args);

  if (!result.success) {
    return {
      success: false,
      error: "INVALID_ARGUMENTS",
    };
  }

  return {
    success: true,
    data: {
      callId: call.id,
      name: "subagent",
      arguments: result.data,
    },
  };
}