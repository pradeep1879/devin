import { z } from "zod";

const leaseTokenSchema = z.string().regex(/^[1-9]\d*$/);
const commitShaSchema = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);

export const executionJobSchema = z.object({
  version: z.literal(1),
  executionId: z.string().uuid(),
});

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

export type ExecutionOutcome =
  { reply: string } | { errorCode: "EXECUTION_FAILED"; message: string };

export const pauseForApprovalResultSchema = z.object({
  approvalId: z.string().uuid(),
  runId: z.string().uuid(),
  replayed: z.boolean(),
});
