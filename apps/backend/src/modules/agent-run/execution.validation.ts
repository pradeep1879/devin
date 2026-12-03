import z from "zod";

export const EXECUTION_LEASE_MS=60_000;

export const claimAgentExecutionSchema = z.object({
  executionId: z.string().uuid("Invalid executionId"),
  workerId: z.string().trim().min(1).max(128),
});

export const renewExecutionLeaseSchema = claimAgentExecutionSchema.extend({
  // the worker gets a string over JSON, but the database stores a BigInt.
  leaseToken: z.string().regex(/^[1-9]\d{0,18}$/, "Invalid lease token").
              transform((token) => BigInt(token)) // convert the validation JSON string.
              .pipe(
                z.bigint().max(9_223_372_036_854_775_807n, "Invalid lease token")
              )
});

export const completeAgentExecutionSchema = renewExecutionLeaseSchema.extend({
  reply: z.string().trim().min(1).max(20_000),
});

export const executionFailureMessages = {
  EXECUTION_FAILED: "The agent could not finish this run.",
  EXECUTION_TIMEOUT: "The run reached its execution time limit.",
} as  const;

export const failAgentExecutionSchema = renewExecutionLeaseSchema.extend({
  errorCode: z.enum(["EXECUTION_FAILED", "EXECUTION_TIMEOUT"]),
});
