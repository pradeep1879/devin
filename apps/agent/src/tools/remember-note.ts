import type { ResponsesRequestToolFunction } from "@openrouter/sdk/models";
import { z } from "zod";

import type { createAgentMemoryStore } from "../memory/agent-memory.ts";

const noteArgumentsSchema = z.strictObject({
  key: z.string().trim().min(1).max(128).describe("Stable key for this topic."),
  kind: z.enum(["FACT", "DECISION", "CONSTRAINT", "PROGRESS", "LESSON"]),
  content: z
    .string()
    .trim()
    .min(1)
    .max(4_000)
    .describe("A concise note for future runs."),
});

const { $schema, ...parameters } = z.toJSONSchema(noteArgumentsSchema, {
  target: "draft-7",
  io: "input",
});

export const rememberNoteDefinition: ResponsesRequestToolFunction = {
  type: "function",
  name: "remember_note",
  description:
    "Save a verified project convention, fact, or decision for later runs in this conversation. Reuse the same key when a note changes. Omit secrets and transient details.",
  parameters,
};

export async function rememberNote(
  argumentsJson: string,
  memory: ReturnType<typeof createAgentMemoryStore>,
  signal: AbortSignal,
) {
  let args: unknown;
  try {
    args = JSON.parse(argumentsJson);
  } catch {
    return {
      status: "invalid_arguments",
      reason: "Expected JSON with key, kind, and content.",
    };
  }

  const note = noteArgumentsSchema.safeParse(args);
  if (!note.success) {
    return {
      status: "invalid_arguments",
      reason: "Provide a valid key, kind, and content.",
    };
  }

  try {
    const receipt = await memory.upsertNote(note.data);
    return {
      status: "saved",
      memoryId: receipt.memoryId,
      memoryStatus: receipt.status,
    };
  } catch {
    signal.throwIfAborted();
    return { status: "failed", reason: "Could not save the agent note." };
  }
}
