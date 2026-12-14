import { z } from "zod";

export const claimAgentExecutionSchema = z.object({
  executionId: z.string().uuid("Invalid executionId"),
  workerId: z.string().trim().min(1).max(128),
});

export const renewExecutionLeaseSchema = claimAgentExecutionSchema.extend({
  // the worker gets a string over JSON, but the database stores a BigInt.
  leaseToken: z
    .string()
    .regex(/^[1-9]\d{0,18}$/, "Invalid lease token")
    .transform((token) => BigInt(token)) // convert the validation JSON string.
    .pipe(z.bigint().max(9_223_372_036_854_775_807n, "Invalid lease token")),
});

export const workspaceStartSchema = z.object({
  commitSha: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/),
  revisionId: z.string().uuid().nullable(),
});
export type WorkspaceStart = z.infer<typeof workspaceStartSchema>;
const approvalDetails = z.object({
  callId: z.string().min(1),
  scope: z.enum(["workspace", "github", "deployment"]),
  requestedCommand: z.string().min(1),
  reason: z.string().min(1),
});

export const approvalCheckpointStateSchema = z.object({
  schemaVersion: z.literal(1),
  requestHash: z.string().length(64),
  workspaceStart: workspaceStartSchema,
  transcript: z.array(z.record(z.string(), z.json())).min(1),
  approval: z.discriminatedUnion("status", [
    approvalDetails.extend({ status: z.literal("PENDING") }),
    approvalDetails.extend({
      status: z.literal("APPROVED"),
      approvedByUserId: z.string(),
      approvedAt: z.string(),
      resumeExecutionId: z.string().uuid(),
    }),
  ]),
});
