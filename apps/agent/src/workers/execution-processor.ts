import { callExecutionApi } from "../services/execution-api";
import z from "zod";
import { runExecution } from "../services/execution-runner";
import { startExecutionHeartbeat } from "../services/execution-heartbeat";

export const executionJobSchema = z.object({
  version: z.literal(1),
  executionId: z.string().uuid()
});


const claimResultSchema = z.discriminatedUnion("claimed" ,[
  z.object({claimed: z.literal(false)}),
  z.object({
    claimed: z.literal(true),
    executionId: z.string().uuid(),
    workerId: z.string(),
    leaseToken: z.string().regex(/^[1-9]\d*$/),
    task: z.object({ instructions: z.string() }),
  })
]);


const completionResultSchema = z.discriminatedUnion("completed", [
  z.object({ completed: z.literal(false) }),
  z.object({
    completed: z.literal(true),
    finalMessageId: z.string().uuid()
  })
]);

const failureResultSchema = z.object({ failed: z.boolean() });


export async function processExecutionJob(
  job: { name: string; data: unknown },
  workerId: string,
) {
  // check the queue contract before asking the backend for a lease.
  if (job.name !== "execute") {
    throw new Error(`Unsupported agent job: ${job.name}`);
  }

  const { executionId } = executionJobSchema.parse(job.data);

  const claim = await callExecutionApi(
    {
      executionId,
      action: "claim",
      body: { workerId },
    },
    (data) => claimResultSchema.parse(data),
  );

  // a duplicate delivery can arrive after another worker has claimed the job.
  if (!claim.claimed) {
    return { status: "skipped" as const };
  }

  if (claim.executionId !== executionId || claim.workerId !== workerId) {
    throw new Error("Claim response does not match this job and worker");
  }

  const lease = { workerId, leaseToken: claim.leaseToken };
  const heartbeat = startExecutionHeartbeat({ executionId, ...lease });

  let outcome: { reply: string } | { errorCode: "EXECUTION_FAILED" };

  try {
    const reply = await runExecution({
      task: claim.task,
      signal: heartbeat.signal,
    });

    outcome = { reply };
  } catch {
    // keep this catch around the runner so HTTP errors follow recovery.
    outcome = { errorCode: "EXECUTION_FAILED" };
  } finally {
    // Stop the background loop before sending the final result.
    await heartbeat.stop();
  }

  // if the heartbeat lost the lease, stop before reporting an outcome.
  heartbeat.signal.throwIfAborted();

  if ("errorCode" in outcome) {
    const failure = await callExecutionApi(
      {
        executionId,
        action: "fail",
        body: { ...lease, errorCode: outcome.errorCode },
      },
      (data) => failureResultSchema.parse(data),
    );

    if (!failure.failed) {
      throw new Error("Backend did not accept the execution failure");
    }

    // the failure is saved in PostgreSQL. Now BullMQ can mark the job failed.
    throw new Error("Agent execution failed");
  }

  const completion = await callExecutionApi(
    {
      executionId,
      action: "complete",
      body: { ...lease, reply: outcome.reply },
    },
    (data) => completionResultSchema.parse(data),
  );

  if (!completion.completed) {
    throw new Error("Backend did not accept the execution completion");
  }

  // returning here tells BullMQ the backend saved the reply.
  return {
    status: "completed" as const,
    finalMessageId: completion.finalMessageId,
  };
}