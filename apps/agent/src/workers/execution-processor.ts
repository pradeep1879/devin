import { z } from "zod";

import { callExecutionApi } from "../services/execution-api.ts";
import { startExecutionHeartbeat } from "../services/execution-heartbeat.ts";
import { runExecution } from "../services/execution-runner.ts";
import { checkpointResultSchema, claimResultSchema, completionResultSchema, executionJobSchema, failureResultSchema, prepareResultSchema, stopResultSchema, type ExecutionOutcome } from "./execution-helper.ts";




export async function processExecutionJob(
  job: { name: string; data: unknown },
  workerId: string,
) {
  if (job.name !== "execute") {
    throw new Error(`Unsupported agent job: ${job.name}`);
  }

  const { executionId } = executionJobSchema.parse(job.data);
  const claim = await callExecutionApi(
    { executionId, action: "claim", body: { workerId } },
    (data) => claimResultSchema.parse(data),
  );

  // a duplicate delivery can land after another worker claimed the job.
  if (!claim.claimed) {
    return { status: "skipped" as const };
  }

  if (claim.executionId !== executionId || claim.workerId !== workerId) {
    throw new Error("Claim response does not match this job and worker");
  }

  const { task, effectiveConfig } = claim;
  const lease = { workerId, leaseToken: claim.leaseToken };
  const heartbeat = startExecutionHeartbeat({ executionId, ...lease });
  const sandboxRequest = { executionId, signal: heartbeat.signal };
  const runnerInput = { task, signal: heartbeat.signal };

  async function runClaimedExecution(): Promise<ExecutionOutcome> {
    // git-backed executions already have a starting commit pinned.
    if (!effectiveConfig?.workspaceStart) {
      try {
        return { reply: await runExecution(runnerInput) };
      } catch {
        return { errorCode: "EXECUTION_FAILED", message: "Agent execution failed" };
      }
    }

    const prepared = await callExecutionApi(
      { ...sandboxRequest, action: "sandbox/prepare", body: lease },
      (data) => prepareResultSchema.parse(data),
    );

    if (!prepared.prepared) {
      if (prepared.reason === "LEASE_LOST") {
        throw new Error("Execution lease lost during sandbox preparation");
      }

      // a declined prepare response means this request got no write lease.
      return {
        errorCode: "EXECUTION_FAILED",
        message: `Sandbox prepare declined: ${prepared.reason}`,
      };
    }

    heartbeat.signal.throwIfAborted();
    const reply = await runExecution({
      ...runnerInput,
      sandbox: {
        providerSandboxId: prepared.providerSandboxId,
        workingDirectory: prepared.workingDirectory
      }
    });
    heartbeat.signal.throwIfAborted();

    const sessionBody = {
      ...lease,
      sandboxSessionId: prepared.sandboxSessionId,
      workspaceLeaseToken: prepared.workspaceLeaseToken,
    };

    // both a saved revision and no changes let us move on to stop.
    await callExecutionApi(
      { ...sandboxRequest, action: "sandbox/checkpoint", body: sessionBody },
      (data) => checkpointResultSchema.parse(data),
    );

    heartbeat.signal.throwIfAborted();
    const stopped = await callExecutionApi(
      { ...sandboxRequest, action: "sandbox/stop", body: sessionBody },
      (data) => stopResultSchema.parse(data),
    );

    if (stopped.sandboxSessionId !== prepared.sandboxSessionId) {
      throw new Error("Stop response does not match the sandbox session");
    }

    return { reply };
  }

  let outcome: ExecutionOutcome;
  try {
    outcome = await runClaimedExecution();
  } finally {
    // keep renewing through cleanup, then end the loop before the final api call.
    await heartbeat.stop();
  }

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

    throw new Error(outcome.message);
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

  // bullmq can mark the job complete once the backend saves the reply.
  return {
    status: "completed" as const,
    finalMessageId: completion.finalMessageId,
  };
}