import type { ChatStreamToolCall } from "@openrouter/sdk/models";
import type { ContextMessage } from "../context/context.type";

export type PendingToolCall = {
  id: string;
  name: string;
  arguments: string;
}



export function appendToolCall(
  toolCalls: Map<number, PendingToolCall>,
  chunk: ChatStreamToolCall,
) {
  let pending = toolCalls.get(chunk.index);

  if (!pending) {
    pending = {
      id: "",
      name: "",
      arguments: ""
    };

    toolCalls.set(chunk.index, pending);
  }

  const name = chunk.function?.name;

  if (chunk.id && pending.id && chunk.id !== pending.id) {
    throw new Error("CONFLICTING_TOOL_CALL_ID");
  }

  if (name && pending.name && name !== pending.name) {
    throw new Error("CONFLICTING_TOOL_NAME");
  }

  if (chunk.id) pending.id = chunk.id;

  if (name) pending.name = name;

  pending.arguments += chunk.function?.arguments ?? "";
}

