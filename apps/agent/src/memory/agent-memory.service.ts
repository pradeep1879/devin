import { z } from "zod";
import { renewExecutionLeaseSchema } from "@repo/db/execution-contracts";
import { appendMessages } from "./agent-message.repository.ts";
import { findActiveMemory, saveMemory } from "./agent-memory.repository.ts";

export const appendAgentMessagesSchema = renewExecutionLeaseSchema.extend({
  messages: z
    .array(
      z.object({
        id: z.uuid(),
        role: z.enum(["SYSTEM", "USER", "ASSISTANT", "TOOL"]),
        kind: z.enum([
          "INSTRUCTION",
          "TEXT",
          "TOOL_CALL",
          "TOOL_RESULT",
          "DELEGATION_RESULT",
        ]),
        content: z.record(z.string(), z.json()),
      }),
    )
    .min(1)
    .max(64),
});

export const upsertAgentMemorySchema = renewExecutionLeaseSchema.extend({
  memoryId: z.uuid(),
  key: z.string().trim().min(1).max(128),
  kind: z.enum(["FACT", "DECISION", "CONSTRAINT", "PROGRESS", "LESSON"]),
  content: z.string().trim().min(1).max(4_000),
  importance: z.int32().default(0),
  sourceMessageId: z.uuid().nullable().default(null),
  expiresAt: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value))
    .nullable()
    .default(null),
});

export type AgentMessageInput = z.input<
  typeof appendAgentMessagesSchema
>["messages"][number];
export type AgentMemoryInput = Omit<
  z.input<typeof upsertAgentMemorySchema>,
  keyof z.input<typeof renewExecutionLeaseSchema>
>;

export function appendAgentMessages(
  input: z.input<typeof appendAgentMessagesSchema>,
) {
  const parsed = appendAgentMessagesSchema.parse(input);
  const ids = new Set(parsed.messages.map(({ id }) => id));
  if (ids.size !== parsed.messages.length)
    throw new Error("Agent message IDs must be unique within a batch");
  return appendMessages(parsed);
}

export function upsertAgentMemory(
  input: z.input<typeof upsertAgentMemorySchema>,
) {
  const parsed = upsertAgentMemorySchema.parse(input);
  return saveMemory(parsed);
}

const MAX_MEMORY_NOTES = 12;
const MAX_MEMORY_CHARS = 6_000;

export async function loadAgentMemory(
  tx: Parameters<typeof findActiveMemory>[0],
  input: { agentInstanceId: string; now: Date },
) {
  const notes = await findActiveMemory(tx, input, MAX_MEMORY_NOTES);

  const selected: typeof notes = [];
  let remainingChars = MAX_MEMORY_CHARS;

  for (const note of notes) {
    const length = note.content.length + (note.key?.length ?? 0);

    // keep whole notes and leave room for smaller ones later in the list.
    if (length > remainingChars) continue;

    selected.push(note);
    remainingChars -= length;
  }

  return selected;
}
