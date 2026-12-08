import { createHash } from "node:crypto";
import type { InputsUnion1 } from "@openrouter/sdk/models";
import { z } from "zod";

import { queueChildExecution } from "./delegation-activation.repository.ts";
import { stageChildExecution } from "./delegation-request.repository.ts";

export const delegateTaskArgumentsSchema = z.strictObject({
  childDefinitionId: z.uuid(),
  title: z.string().trim().min(1).max(200),
  instructions: z.string().trim().min(1),
});

export { DelegationRejectedError } from "./delegation-error.ts";

const delegateTaskSchema = delegateTaskArgumentsSchema.extend({
  parentExecutionId: z.uuid(),
  workerId: z.string().trim().min(1),
  leaseToken: z
    .string()
    .regex(/^[1-9]\d{0,18}$/)
    .transform(BigInt),
  delegationKey: z.string().trim().min(1),
});
export type DelegationRequest = z.output<typeof delegateTaskSchema>;

export async function delegateTask(input: {
  parentExecutionId: string;
  workerId: string;
  leaseToken: string;
  childDefinitionId: string;
  delegationKey: string;
  title: string;
  instructions: string;
}) {
  const job = delegateTaskSchema.parse(input);

  return stageChildExecution(job);
}

const activateDelegatedTaskSchema = z.object({
  parentExecutionId: z.uuid(),
  childExecutionId: z.uuid(),
  checkpointId: z.uuid(),
  workerId: z.string().trim().min(1),
  leaseToken: z
    .string()
    .regex(/^[1-9]\d{0,18}$/)
    .transform(BigInt),
  transcript: z.array(z.record(z.string(), z.json())).min(1).max(256),
});
export type DelegationActivation = z.output<typeof activateDelegatedTaskSchema>;

export async function activateDelegatedTask(input: {
  parentExecutionId: string;
  childExecutionId: string;
  checkpointId: string;
  workerId: string;
  leaseToken: string;
  transcript: readonly InputsUnion1[];
}) {
  const job = activateDelegatedTaskSchema.parse({
    ...input,
    transcript: JSON.parse(JSON.stringify(input.transcript)),
  });

  const requestHash = createHash("sha256")
    .update(
      JSON.stringify({
        childExecutionId: job.childExecutionId,
        transcript: job.transcript,
      }),
    )
    .digest("hex");

  return queueChildExecution(job, requestHash);
}
