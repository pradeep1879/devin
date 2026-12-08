import { randomUUID } from "node:crypto";
import { workspaceStartSchema } from "@repo/db/execution-contracts";
import { z } from "zod";

import { finishChildExecution } from "../orchestration/child-execution.repository.ts";
import {
  claimAgentExecution,
  completeAgentExecution,
  failAgentExecution,
} from "../execution/execution.service.ts";
import { retryExecutionWrite } from "../execution/retry-execution-write.ts";
import { loadExecutionContext } from "../context/execution-context.service.ts";

import { activateDelegatedTask } from "../orchestration/delegation.service.ts";
import { callBackendExecutionApi } from "../services/backend-execution-api.ts";
import { startExecutionHeartbeat } from "../services/execution-heartbeat.ts";
import { runExecution } from "../services/execution-runner.ts";
import {
  checkpointResultSchema,
  executionJobSchema,
  pauseForApprovalResultSchema,
  prepareResultSchema,
  stopResultSchema,
  type ExecutionOutcome,
} from "./execution-helper.ts";
import { createAgentMemoryStore } from "../memory/agent-memory.ts";

const claimConfigSchema = z.object({
  workspaceStart: workspaceStartSchema.optional(),
});

type PauseRequest = Extract<
  Parameters<typeof callBackendExecutionApi>[0],
  { action: "pause-for-approval" }
>;

type JobOutcome =
  | ExecutionOutcome
  | { pauseRequest: PauseRequest }
  | { delegation: Parameters<typeof activateDelegatedTask>[0] };

export async function processExecutionJob(
  job: { name: string; data: unknown },
  workerId: string,
) {
  if (job.name !== "execute") {
    throw new Error(`Unsupported agent job: ${job.name}`);
  }

  const { executionId } = executionJobSchema.parse(job.data);
  const claim = await claimAgentExecution({ executionId, workerId });

  if (!claim.claimed) return { status: "skipped" as const };

  const isChild = claim.parentExecutionId !== null;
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
    const context = await loadExecutionContext({ executionId, ...lease });
    signal.throwIfAborted();

    const { workspaceStart } = claimConfigSchema.parse(claim.effectiveConfig);
    if (
      context.mode !== "fresh" &&
      (workspaceStart?.commitSha !== context.config.workspaceStart?.commitSha ||
        workspaceStart?.revisionId !==
          context.config.workspaceStart?.revisionId)
    ) {
      throw new Error(
        "Resume context does not match the claimed workspace revision",
      );
    }

    const usesGitWorkspace = Boolean(workspaceStart);

    // prepare can acquire the workspace before its response comes back.
    canFinalize = !usesGitWorkspace;
    const prepared = usesGitWorkspace
      ? await callBackendExecutionApi(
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
        lease: { executionId, ...lease },
        memory,
        signal,
        sandbox: prepared && {
          providerSandboxId: prepared.providerSandboxId,
          workingDirectory: prepared.workingDirectory,
        },
      });

      if (result.status === "waiting_for_child") {
        outcome = {
          delegation: {
            ...lease,
            parentExecutionId: executionId,
            childExecutionId: result.childExecutionId,
            checkpointId: randomUUID(),
            transcript: result.transcript,
          },
        };
      } else if (result.status === "approval_required") {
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
      await callBackendExecutionApi(
        { ...request, action: "sandbox/checkpoint", body: session },
        (data) => checkpointResultSchema.parse(data),
      );

      signal.throwIfAborted();
      const stopped = await callBackendExecutionApi(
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
    // yield and completion clear the lease themselves.
    await heartbeat.stop();
  }

  signal.throwIfAborted();

  if ("delegation" in outcome) {
    const { delegation } = outcome;
    // any parent sandbox has been checkpointed and stopped before the child starts.
    const receipt = await retryExecutionWrite(
      () => activateDelegatedTask(delegation),
      signal,
    );
    return {
      status: "waiting_for_child" as const,
      childExecutionId: receipt.executionId,
    };
  }

  if ("pauseRequest" in outcome) {
    const { pauseRequest } = outcome;
    const sendPause = () =>
      callBackendExecutionApi(pauseRequest, (data) =>
        pauseForApprovalResultSchema.parse(data),
      );

    const receipt = await retryExecutionWrite(sendPause, signal);

    if (receipt.approvalId !== pauseRequest.body.approvalId) {
      throw new Error("Pause response does not match the requested approval");
    }

    return {
      status: "waiting_for_approval" as const,
      approvalId: receipt.approvalId,
      runId: receipt.runId,
    };
  }

  if (isChild) {
    const result =
      "errorCode" in outcome
        ? {
            status: "failed" as const,
            summary: "The child agent could not finish its task.",
          }
        : { status: "completed" as const, summary: outcome.reply };
    const receipt = await retryExecutionWrite(
      () => finishChildExecution({ executionId, ...lease, result }),
      signal,
    );
    return {
      status: "child_finished" as const,
      resumeExecutionId: receipt.resumeExecutionId,
    };
  }

  if ("errorCode" in outcome) {
    const { errorCode, message } = outcome;
    const failure = await retryExecutionWrite(
      () => failAgentExecution({ executionId, ...lease, errorCode }),
      signal,
    );

    if (!failure.failed) {
      throw new Error(
        "Execution lease was lost before failure could be recorded",
      );
    }

    throw new Error(message);
  }

  const { reply } = outcome;
  const completion = await retryExecutionWrite(
    () => completeAgentExecution({ executionId, ...lease, reply }),
    signal,
  );

  if (!completion.completed) {
    throw new Error(
      "Execution lease was lost before completion could be recorded",
    );
  }

  return {
    status: "completed" as const,
    finalMessageId: completion.finalMessageId,
  };
}
