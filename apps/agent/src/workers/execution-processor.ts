import { randomUUID } from "node:crypto";

import { callExecutionApi } from "../services/execution-api.ts";
import { startExecutionHeartbeat } from "../services/execution-heartbeat.ts";
import { runExecution } from "../services/execution-runner.ts";
import {
  checkpointResultSchema,
  claimResultSchema,
  completionResultSchema,
  executionContextResultSchema,
  executionJobSchema,
  failureResultSchema,
  pauseForApprovalResultSchema,
  prepareResultSchema,
  stopResultSchema,
  type ExecutionOutcome,
} from "./execution-helper.ts";
import { createAgentMemoryStore } from "../memory/agent-memory.ts";

type PauseRequest = Extract<
  Parameters<typeof callExecutionApi>[0],
  { action: "pause-for-approval" }
>;

type JobOutcome = ExecutionOutcome | { pauseRequest: PauseRequest };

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

  if (!claim.claimed) return { status: "skipped" as const };

  if (claim.executionId !== executionId || claim.workerId !== workerId) {
    throw new Error("Claim response does not match this job and worker");
  }

  const lease = { workerId, leaseToken: claim.leaseToken };
  const heartbeat = startExecutionHeartbeat({ executionId, ...lease });
  const { signal } = heartbeat;

  const memory = createAgentMemoryStore({ executionId, ...lease, signal });

  const request = { executionId, signal };

  const failureOutcome = (error: unknown): ExecutionOutcome => ({
    errorCode: "EXECUTION_FAILED",
    message: error instanceof Error ? error.message : "Agent execution failed",
  });

  let outcome: JobOutcome;
  let canFinalize = true;

  try {
    const context = await callExecutionApi(
      { ...request, action: "context", body: lease },
      (data) => executionContextResultSchema.parse(data),
    );

    if (context.executionId !== executionId) {
      throw new Error("Context response does not match this job");
    }
    const workspaceStart = claim.effectiveConfig?.workspaceStart;
    if (context.mode === "resume" && (
      !workspaceStart ||
      workspaceStart.commitSha !== context.config.workspaceStart.commitSha ||
      workspaceStart.revisionId !== context.config.workspaceStart.revisionId
    )) {
      throw new Error("Approval resume does not match the claimed workspace revision");
    }

    const usesGitWorkspace = Boolean(workspaceStart);

    // prepare can acquire the workspace before its response comes back.
    canFinalize = !usesGitWorkspace;
    const prepared = usesGitWorkspace
      ? await callExecutionApi(
          { ...request, action: "sandbox/prepare", body: lease },
          (data) => prepareResultSchema.parse(data),
        )
      : undefined;

    if (prepared && !prepared.prepared) {
      canFinalize = prepared.reason !== "LEASE_LOST";
      throw new Error(`Sandbox prepare declined: ${prepared.reason}`);
    }

    const session = prepared && {
      ...lease,
      sandboxSessionId: prepared.sandboxSessionId,
      workspaceLeaseToken: prepared.workspaceLeaseToken,
    };

    try {
      const result = await runExecution({
        context,
        memory,
        signal,
        sandbox: prepared && {
          providerSandboxId: prepared.providerSandboxId,
          workingDirectory: prepared.workingDirectory,
        },
      });

      if (result.status === "approval_required") {
        if (!session) throw new Error("Approval requires a prepared sandbox");

        outcome = {
          pauseRequest: {
            executionId,
            action: "pause-for-approval",
            body: {
              ...session,
              // make the id once so a retry can use the same request.
              approvalId: randomUUID(),
              approval: result.approval,
              transcript: result.transcript,
            },
          },
        };
      } else {
        outcome = { reply: result.reply };
      }
    } catch (error) {
      signal.throwIfAborted();
      // bash uses an aggregate error when command cleanup is uncertain.
      if (error instanceof AggregateError) throw error;
      outcome = failureOutcome(error);
    }

    if (session) {
      // save the draft before stopping its sandbox.
      await callExecutionApi(
        { ...request, action: "sandbox/checkpoint", body: session },
        (data) => checkpointResultSchema.parse(data),
      );

      signal.throwIfAborted();
      const stopped = await callExecutionApi(
        { ...request, action: "sandbox/stop", body: session },
        (data) => stopResultSchema.parse(data),
      );

      if (stopped.sandboxSessionId !== session.sandboxSessionId) {
        throw new Error("Stop response does not match the prepared sandbox");
      }

      canFinalize = true;
    }
  } catch (error) {
    if (!canFinalize || signal.aborted) throw error;
    outcome = failureOutcome(error);
  } finally {
    // the pause endpoint clears the lease, just like completion does.
    await heartbeat.stop();
  }

  signal.throwIfAborted();

  if ("pauseRequest" in outcome) {
    const { pauseRequest } = outcome;
    const sendPause = () => callExecutionApi(
      pauseRequest,
      (data) => pauseForApprovalResultSchema.parse(data),
    );

    const receipt = await sendPause().catch((error: unknown) => {
      const retryable = error instanceof Error && (
        error.name === "TimeoutError" ||
        "code" in error ||
        ("statusCode" in error &&
          typeof error.statusCode === "number" &&
          error.statusCode >= 500 &&
          error.statusCode < 600)
      );

      if (!retryable) throw error;

      // the first call may have committed before the response was lost.
      return sendPause();
    });

    if (receipt.approvalId !== pauseRequest.body.approvalId) {
      throw new Error("Pause response does not match the requested approval");
    }

    return {
      status: "waiting_for_approval" as const,
      approvalId: receipt.approvalId,
      runId: receipt.runId,
    };
  }

  if ("errorCode" in outcome) {
    const failure = await callExecutionApi(
      { executionId, action: "fail", body: { ...lease, errorCode: outcome.errorCode } },
      (data) => failureResultSchema.parse(data),
    );

    if (!failure.failed) {
      throw new Error("Backend did not accept the execution failure");
    }

    throw new Error(outcome.message);
  }

  const completion = await callExecutionApi(
    { executionId, action: "complete", body: { ...lease, reply: outcome.reply } },
    (data) => completionResultSchema.parse(data),
  );

  if (!completion.completed) {
    throw new Error("Backend did not accept the execution completion");
  }

  return { status: "completed" as const, finalMessageId: completion.finalMessageId };
}
