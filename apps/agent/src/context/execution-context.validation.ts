import { workspaceStartSchema } from "@repo/db/execution-contracts";
import {
  InputsUnion1$outboundSchema,
  type InputsUnion1,
} from "@openrouter/sdk/models";
import { z } from "zod";

const executionContextBaseSchema = z.object({
  executionId: z.string().uuid(),
  task: z.object({ instructions: z.string().min(1) }),
  config: z.object({
    model: z.string().min(1),
    allowedTools: z.array(z.string()),
    systemPrompt: z.string().min(1),
    canDelegate: z.boolean().default(false),
    childDefinitions: z
      .array(
        z.object({
          id: z.uuid(),
          name: z.string(),
        }),
      )
      .default([]),
  }),
});

// check that the sdk can replay the item and keep its original fields.
const transcriptItemSchema = z.custom<InputsUnion1>(
  (item) => InputsUnion1$outboundSchema.safeParse(item).success,
  "Invalid saved transcript item",
);

const memoryNoteSchema = z.object({
  id: z.uuid(),
  key: z.string().nullable(),
  kind: z.enum(["FACT", "DECISION", "CONSTRAINT", "PROGRESS", "LESSON"]),
  content: z.string().min(1),
});

export const executionContextSchema = z.discriminatedUnion("mode", [
  executionContextBaseSchema.extend({
    mode: z.literal("fresh"),
    memory: z.array(memoryNoteSchema).max(12).default([]),
    history: z.array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().min(1),
      }),
    ),
  }),
  executionContextBaseSchema.extend({
    mode: z.literal("resume"),
    config: executionContextBaseSchema.shape.config.extend({
      workspaceStart: workspaceStartSchema,
    }),
    resume: z.object({
      approvalId: z.string().uuid(),
      scope: z.enum(["workspace", "github", "deployment"]),
      requestedCommand: z.string().min(1),
      toolCall: z.object({
        type: z.literal("function_call"),
        name: z.literal("bash"),
        callId: z.string().min(1),
        arguments: z.string(),
        id: z.string().optional(),
        status: z.literal("completed").optional(),
      }),
      transcript: z.array(transcriptItemSchema).min(1).max(256),
    }),
  }),
  executionContextBaseSchema.extend({
    mode: z.literal("delegation_resume"),
    config: executionContextBaseSchema.shape.config.extend({
      // a text-only parent can resume without a git draft.
      workspaceStart: workspaceStartSchema.optional(),
    }),
    resume: z.object({
      transcript: z.array(transcriptItemSchema).min(1).max(256),
      toolResult: z.object({
        type: z.literal("function_call_output"),
        callId: z.string().min(1),
        output: z.string().min(1),
      }),
    }),
  }),
]);
