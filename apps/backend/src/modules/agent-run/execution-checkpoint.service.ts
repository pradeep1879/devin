import type { JSONType } from "zod";

import type { prisma } from "../../infra/database/client.ts";
import type { resolveExecutionStartRevision } from "../runs/run.policy.ts";

type Transaction = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
type WorkspaceStart = ReturnType<typeof resolveExecutionStartRevision>;

type SaveAgentCheckpointInput = {
  executionId: string;
  agentInstanceId: string;
  checkpointId?: string;
  phase: "TOOL" | "FINALIZING";
  workspaceStart: WorkspaceStart | null;
  state: Record<string, JSONType>;
};

export async function saveAgentCheckpoint(
  tx: Transaction,
  input: SaveAgentCheckpointInput,
) {
  const {
    executionId,
    agentInstanceId,
    checkpointId,
    phase,
    workspaceStart,
    state,
  } = input;

  // the caller holds the execution lock so the cursor and version stay in sync.
  const [messages, checkpoints] = await Promise.all([
    tx.agentMessage.aggregate({
      where: { executionId, agentInstanceId },
      _max: { sequence: true },
    }),
    tx.agentCheckpoint.aggregate({
      where: { executionId },
      _max: { version: true },
    }),
  ]);

  const lastMessageSequence = messages._max.sequence ?? 0n;
  const checkpoint = await tx.agentCheckpoint.create({
    data: {
      id: checkpointId,
      executionId,
      agentInstanceId,
      phase,
      version: (checkpoints._max.version ?? 0) + 1,
      lastMessageSequence,
      workspaceRevisionId: workspaceStart?.revisionId ?? null,
      // keep the sha even when the draft is still on its original commit.
      state: { ...state, schemaVersion: 1, workspaceStart },
    },
    select: { id: true, version: true },
  });

  // move the pointer in the same transaction as the save.
  await tx.agentExecution.update({
    where: { id: executionId, agentInstanceId },
    data: { latestCheckpointId: checkpoint.id, phase },
  });

  return {
    checkpointId: checkpoint.id,
    version: checkpoint.version,
    lastMessageSequence: lastMessageSequence.toString(),
  };
}