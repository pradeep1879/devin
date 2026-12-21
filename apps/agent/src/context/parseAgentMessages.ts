import { z } from "zod";
import type { AgentMessageInput } from "../agent-loop/message.types";


const callId = z.string().min(1);
const toolCall = z.discriminatedUnion("name", [
  z.object({
    callId,
    name: z.literal("bash"),
    arguments: z.object({ command: z.string() }),
  }),
  z.object({
    callId,
    name: z.literal("subagent"),
    arguments: z.object({ task: z.string() }),
  }),
]);

const assistantContent = z.union([
  z.strictObject({ text: z.string(), chatMessageId: z.string().optional() }),
  z.strictObject({
    text: z.string().optional(),
    toolCalls: z.tuple([toolCall], toolCall),
  }),
]);

const toolContent = z.union([
  z.strictObject({
    callId,
    name: z.literal("bash"),
    result: z.object({ stdout: z.string(), stderr: z.string(), exitCode: z.int() }),
  }),
  z.strictObject({
    callId,
    name: z.literal("subagent"),
    result: z.object({ childAgentId: z.string(), text: z.string() }),
  }),
  z.strictObject({
    callId,
    name: z.enum(["bash", "subagent"]),
    error: z.object({ code: z.string(), message: z.string() }),
  }),
]);

// Prisma returns JSON. Check its shape and drop the database-only sequence field.
const savedMessage: z.ZodType<AgentMessageInput> = z.discriminatedUnion("role", [
  z.object({ role: z.literal("SYSTEM"), content: z.object({ text: z.string() }) }),
  z.object({
    role: z.literal("USER"),
    content: z.object({ chatMessageId: z.string(), text: z.string() }),
  }),
  z.object({ role: z.literal("ASSISTANT"), content: assistantContent }),
  z.object({ role: z.literal("TOOL"), content: toolContent }),
]);

export function parseAgentMessages(rows: readonly unknown[]): AgentMessageInput[] {
  const messages: AgentMessageInput[] = [];
  const pending = new Map<string, string>();

  for (const row of rows) {
    const parsed = savedMessage.safeParse(row);
    if (!parsed.success) throw new Error("INVALID_AGENT_MESSAGE");
    const message = parsed.data;

    // Parallel tools can finish in any order. Match each result to its call.
    if (message.role === "TOOL") {
      const { callId, name } = message.content;
      if (pending.get(callId) !== name) throw new Error("UNEXPECTED_TOOL_RESULT");
      pending.delete(callId);
    } else if (pending.size > 0) {
      throw new Error("INCOMPLETE_TOOL_CALLS");
    } else if (message.role === "ASSISTANT" && message.content.toolCalls) {
      for (const call of message.content.toolCalls) {
        if (pending.has(call.callId)) throw new Error("DUPLICATE_TOOL_CALL");
        pending.set(call.callId, call.name);
      }
    }

    messages.push(message);
  }

  if (pending.size > 0) throw new Error("INCOMPLETE_TOOL_CALLS");
  return messages;
}
