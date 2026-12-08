import { z } from "zod";
import {
  workspaceStartSchema,
  type WorkspaceStart,
} from "@repo/db/execution-contracts";
import type { Transaction } from "../infra/database/transaction.ts";
import {
  findDelegationCheckpoint,
  findDelegationResult,
  findExpectedChild,
  type ContextExecution,
} from "./execution-context.repository.ts";


export async function loadDelegationResumeContext(
  tx: Transaction,
  execution: ContextExecution,
  config: {
    resumeFromDelegationCheckpointId: string;
    delegationResultId: string;
    workspaceStart?: WorkspaceStart;
  },
) {
  const checkpoint = await findDelegationCheckpoint(
    tx,
    execution,
    config.resumeFromDelegationCheckpointId,
  );
  if (!checkpoint) throw new Error("Delegation checkpoint is unavailable");

  const saved = z
    .object({
      kind: z.literal("delegation"),
      schemaVersion: z.literal(1),
      childExecutionId: z.uuid(),
      callId: z.string().min(1),
      workspaceStart: workspaceStartSchema.nullable(),
      transcript: z.array(z.record(z.string(), z.json())).min(1).max(256),
    })
    .safeParse(checkpoint.state);
  if (!saved.success) throw new Error("Delegation checkpoint is invalid");

  const { childExecutionId, callId, transcript, workspaceStart } = saved.data;

  // resume on the exact draft saved when the parent yielded.
  if (
    checkpoint.workspaceRevisionId !== (workspaceStart?.revisionId ?? null) ||
    workspaceStart?.commitSha !== config.workspaceStart?.commitSha ||
    workspaceStart?.revisionId !== config.workspaceStart?.revisionId ||
    (workspaceStart && execution.workspaceId === null)
  )
    throw new Error("Saved draft does not match the parent continuation");

  const expectedChild = await findExpectedChild(tx, {
    childExecutionId,
    runId: execution.runId,
    parentExecutionId: checkpoint.executionId,
    parentTaskId: execution.task.id,
    callId,
  });
  if (!expectedChild) throw new Error("Saved delegation task is unavailable");

  // a resumed child reports its result from its final attempt.
  const communication = await findDelegationResult(tx, execution, {
    resultId: config.delegationResultId,
    parentExecutionId: checkpoint.executionId,
    ...expectedChild,
  });
  if (!communication) throw new Error("Child result is unavailable");

  const result = z
    .object({
      agentId: z.uuid(),
      callId: z.string().min(1),
      resumeExecutionId: z.uuid(),
      status: z.enum(["completed", "failed"]),
      summary: z.string().min(1),
      filesChanged: z.array(z.string()),
      decisions: z.array(z.string()),
      unresolvedIssues: z.array(z.string()),
    })
    .safeParse(communication.content);

  if (
    !result.success ||
    result.data.resumeExecutionId !== execution.id ||
    result.data.callId !== callId ||
    result.data.agentId !== communication.senderAgentId ||
    result.data.agentId !== communication.senderExecution.agentInstanceId ||
    result.data.status.toUpperCase() !== communication.senderExecution.status
  )
    throw new Error("Child result does not match the parent continuation");

  const calls = transcript.filter(
    (item) => item.type === "function_call" && item.callId === callId,
  );
  if (
    calls.length !== 1 ||
    calls[0]?.name !== "delegate_task" ||
    transcript.some(
      (item) => item.type === "function_call_output" && item.callId === callId,
    )
  )
    throw new Error("Delegation call is no longer pending");

  const {
    agentId,
    status,
    summary,
    filesChanged,
    decisions,
    unresolvedIssues,
  } = result.data;

  return {
    mode: "delegation_resume" as const,
    resume: {
      transcript,
      toolResult: {
        type: "function_call_output" as const,
        callId,
        output: JSON.stringify({
          agentId,
          status,
          summary,
          filesChanged,
          decisions,
          unresolvedIssues,
        }),
      },
    },
  };
}
