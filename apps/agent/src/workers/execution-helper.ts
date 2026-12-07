import z from "zod";
import {
  InputsUnion1$outboundSchema,
  type InputsUnion1,
} from "@openrouter/sdk/models";

const leaseTokenSchema = z.string().regex(/^[1-9]\d*$/);
const commitShaSchema = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);

const workspaceStartSchema = z.object({
  commitSha: commitShaSchema,
  revisionId: z.string().uuid().nullable(),
});

export const executionJobSchema = z.object({
  version: z.literal(1),
  executionId: z.string().uuid(),
});

export const claimResultSchema = z.discriminatedUnion("claimed", [
  z.object({ claimed: z.literal(false) }),
  z.object({
    claimed: z.literal(true),
    executionId: z.string().uuid(),
    workerId: z.string(),
    leaseToken: leaseTokenSchema,
    task: z.object({ instructions: z.string() }),
    effectiveConfig: z.object({
      workspaceStart: z.object({
        commitSha: commitShaSchema,
        revisionId: z.string().uuid().nullable(),
      }).optional(),
    }).optional(),
  }),
]);

export const prepareResultSchema = z.discriminatedUnion("prepared", [
  z.object({
    prepared: z.literal(false),
    reason: z.string(),
  }),
  z.object({
    prepared: z.literal(true),
    sandboxSessionId: z.string().uuid(),
    providerSandboxId: z.string().min(1),
    workingDirectory: z.string().min(1),
    workspaceLeaseToken: leaseTokenSchema,
  }),
]);

export const checkpointResultSchema = z.discriminatedUnion("saved", [
  z.object({ saved: z.literal(false), reason: z.literal("NO_CHANGES") }),
  z.object({
    saved: z.literal(true),
    revisionId: z.string().uuid(),
    commitSha: commitShaSchema,
    replayed: z.boolean(),
  }),
]);

export const stopResultSchema = z.object({
  stopped: z.literal(true),
  sandboxSessionId: z.string().uuid(),
  replayed: z.boolean(),
});

export const completionResultSchema = z.discriminatedUnion("completed", [
  z.object({ completed: z.literal(false) }),
  z.object({
    completed: z.literal(true),
    finalMessageId: z.string().uuid(),
  }),
]);

export const failureResultSchema = z.object({ failed: z.boolean() });

export type ExecutionOutcome =
  | { reply: string }
  | { errorCode: "EXECUTION_FAILED"; message: string };





const executionContextBaseSchema = z.object({
  executionId: z.string().uuid(),
  task: z.object({ instructions: z.string().min(1) }),
  config: z.object({
    model: z.string().min(1),
    allowedTools: z.array(z.string()),
    systemPrompt: z.string().min(1),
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

export const executionContextResultSchema = z.discriminatedUnion("mode", [
  executionContextBaseSchema.extend({
    mode: z.literal("fresh"),
    memory: z.array(memoryNoteSchema).max(12).default([]),
    history: z.array(z.object({
      role: z.enum(["user", "assistant"]),
      text: z.string().min(1),
    })),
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
]);



export const pauseForApprovalResultSchema = z.object({
  approvalId: z.string().uuid(),
  runId: z.string().uuid(),
  replayed: z.boolean(),
});

export const appendAgentMessagesResultSchema = z.object({
  agentInstanceId: z.uuid(),
  replayed: z.boolean(),
  messages: z.array(z.object({
    id: z.uuid(),
    // postgres sequences can outgrow a javascript number.
    sequence: z.string().regex(/^[1-9]\d*$/),
  })).min(1).max(64),
});

