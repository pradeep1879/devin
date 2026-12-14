import type { JSONType } from "zod";

import type { prisma } from "./client.ts";
import type { WorkspaceStart } from "./execution-contracts.ts";

type Transaction = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

type SaveAgentCheckpointInput = {
  executionId: string;
  agentInstanceId: string;
  checkpointId?: string;
  phase: "TOOL" | "FINALIZING";
  workspaceStart: WorkspaceStart | null;
  state: Record<string, JSONType>;
};

// Callers hold the execution lock while allocating the next checkpoint version.
export async function readCheckpointCursor(
  tx: Transaction,
  executionId: string,
) {
  const messages = await tx.agentMessage.aggregate({
    where: { executionId },
    _max: { sequence: true },
  });
  const checkpoints = await tx.agentCheckpoint.aggregate({
    where: { executionId },
    _max: { version: true },
  });

  return {
    lastMessageSequence: messages._max.sequence ?? 0n,
    version: (checkpoints._max.version ?? 0) + 1,
  };
}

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

  const cursor = await readCheckpointCursor(tx, executionId);
  const checkpoint = await tx.agentCheckpoint.create({
    data: {
      id: checkpointId,
      executionId,
      agentInstanceId,
      phase,
      ...cursor,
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
    lastMessageSequence: cursor.lastMessageSequence.toString(),
  };
}
