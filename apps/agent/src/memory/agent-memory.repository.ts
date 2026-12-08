import { isDeepStrictEqual } from "node:util";
import { prisma } from "@repo/db";
import { lockActiveExecution } from "../execution/active-execution.repository.ts";
import type { z } from "zod";
import type { upsertAgentMemorySchema } from "./agent-memory.service.ts";

export async function saveMemory(
  input: z.output<typeof upsertAgentMemorySchema>,
) {
  const { executionId, workerId, leaseToken, memoryId, ...note } = input;
  return prisma.$transaction(async (tx) => {
    const { agentInstanceId, now } = await lockActiveExecution(tx, {
      executionId,
      workerId,
      leaseToken,
    });
    const data = { ...note, agentInstanceId, sourceExecutionId: executionId };

    const saved = await tx.agentMemory.findUnique({
      where: { id: memoryId },
      select: {
        agentInstanceId: true,
        sourceExecutionId: true,
        sourceMessageId: true,
        key: true,
        kind: true,
        content: true,
        importance: true,
        expiresAt: true,
        status: true,
        supersedesMemoryId: true,
      },
    });

    if (saved) {
      const { status, supersedesMemoryId, ...savedNote } = saved;
      if (!isDeepStrictEqual(savedNote, data)) {
        throw new Error("Memory ID was already used for a different note");
      }

      // a late retry returns its own revision without replacing the newer note.
      return { memoryId, status, supersedesMemoryId, replayed: true };
    }

    if (note.expiresAt && note.expiresAt <= now) {
      throw new Error("Memory expiry must be in the future");
    }

    if (note.sourceMessageId) {
      const source = await tx.agentMessage.findFirst({
        where: { id: note.sourceMessageId, agentInstanceId },
        select: { id: true },
      });
      if (!source) {
        throw new Error("Source message does not belong to this agent");
      }
    }

    const current = await tx.agentMemory.findFirst({
      where: { agentInstanceId, key: note.key, status: "ACTIVE" },
      select: { id: true },
    });
    const supersedesMemoryId = current?.id ?? null;

    if (current) {
      // free the active key before inserting the new revision.
      await tx.agentMemory.update({
        where: { id: current.id, status: "ACTIVE" },
        data: { status: "SUPERSEDED" },
      });
    }

    const inserted = await tx.agentMemory.createMany({
      data: { id: memoryId, ...data, status: "ACTIVE", supersedesMemoryId },
      skipDuplicates: true,
    });

    if (inserted.count !== 1) {
      // throw inside the transaction so a failed insert leaves the old note active.
      throw new Error("Agent memory conflicts with a saved note");
    }

    return {
      memoryId,
      status: "ACTIVE" as const,
      supersedesMemoryId,
      replayed: false,
    };
  });
}

export function findActiveMemory(
  tx: Pick<typeof prisma, "agentMemory">,
  { agentInstanceId, now }: { agentInstanceId: string; now: Date },
  limit: number,
) {
  return tx.agentMemory.findMany({
    where: {
      agentInstanceId,
      status: "ACTIVE",
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    orderBy: [{ importance: "desc" }, { updatedAt: "desc" }, { id: "asc" }],
    take: limit,
    select: { id: true, key: true, kind: true, content: true },
  });
}
