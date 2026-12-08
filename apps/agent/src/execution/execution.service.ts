import { z } from "zod";
import {
  claimAgentExecutionSchema,
  renewExecutionLeaseSchema,
} from "@repo/db/execution-contracts";
import { claimExecution } from "./execution-claim.repository.ts";
import { renewLease } from "./execution-lease.repository.ts";
import { completeExecution } from "./execution-completion.repository.ts";
import { failExecution } from "./execution-failure.repository.ts";

export type ExecutionLease = z.input<typeof renewExecutionLeaseSchema>;
export const MAX_REPLY_LENGTH = 20_000;
const completeAgentExecutionSchema = renewExecutionLeaseSchema.extend({
  reply: z.string().trim().min(1).max(MAX_REPLY_LENGTH),
});

const executionFailureMessages = {
  EXECUTION_FAILED: "The agent could not finish this run.",
  EXECUTION_TIMEOUT: "The run reached its execution time limit.",
} as const;

const failAgentExecutionSchema = renewExecutionLeaseSchema.extend({
  errorCode: z.enum(["EXECUTION_FAILED", "EXECUTION_TIMEOUT"]),
});

export function claimAgentExecution(
  input: z.input<typeof claimAgentExecutionSchema>,
) {
  return claimExecution(claimAgentExecutionSchema.parse(input));
}

export function renewExecutionLease(
  input: z.input<typeof renewExecutionLeaseSchema>,
) {
  return renewLease(renewExecutionLeaseSchema.parse(input));
}

export function completeAgentExecution(
  input: z.input<typeof completeAgentExecutionSchema>,
) {
  return completeExecution(completeAgentExecutionSchema.parse(input));
}

export function failAgentExecution(
  input: z.input<typeof failAgentExecutionSchema>,
) {
  const failure = failAgentExecutionSchema.parse(input);
  return failExecution({
    ...failure,
    errorMessage: executionFailureMessages[failure.errorCode],
  });
}
