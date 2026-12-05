import z from "zod";


const leaseTokenSchema = z.string().regex(/^[1-9]\d*$/);
const commitShaSchema = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);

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