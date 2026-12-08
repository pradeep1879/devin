import { saveToolRecords } from "../tools/tool-record.repository.ts";
import { isDeepStrictEqual } from "node:util";
import { prisma } from "@repo/db";
import { lockActiveExecution } from "../execution/active-execution.repository.ts";
import type { z } from "zod";
import type { appendAgentMessagesSchema } from "./agent-memory.service.ts";

export async function appendMessages(
  input: z.output<typeof appendAgentMessagesSchema>,
) {
  const { executionId, workerId, leaseToken, messages } = input;
  const messageIds = messages.map(({ id }) => id);
  return prisma.$transaction(async (tx) => {
    const { agentInstanceId, runId, now } = await lockActiveExecution(tx, {
      executionId,
      workerId,
      leaseToken,
    });
    const existing = await tx.agentMessage.findMany({
      where: { agentInstanceId, executionId, id: { in: messageIds } },
      orderBy: { sequence: "asc" },
      select: {
        id: true,
        sequence: true,
        role: true,
        kind: true,
        content: true,
      },
    });

    if (existing.length > 0) {
      // the worker may be retrying after the write went through.
      const savedMessages = existing.map(({ sequence, ...message }) => message);
      if (!isDeepStrictEqual(savedMessages, messages)) {
        throw new Error("Agent message IDs conflict with saved messages");
      }

      return {
        agentInstanceId,
        replayed: true,
        messages: existing.map(({ id, sequence }) => ({
          id,
          sequence: sequence.toString(),
        })),
      };
    }

    // reserve consecutive numbers from this agent's own counter.
    const { nextMessageSequence } = await tx.agentInstance.update({
      where: { id: agentInstanceId },
      data: { nextMessageSequence: { increment: BigInt(messages.length) } },
      select: { nextMessageSequence: true },
    });

    const firstSequence = nextMessageSequence - BigInt(messages.length);
    const rows = messages.map((message, index) => ({
      ...message,
      agentInstanceId,
      executionId,
      sequence: firstSequence + BigInt(index),
    }));

    const inserted = await tx.agentMessage.createMany({
      data: rows,
      skipDuplicates: true,
    });

    if (inserted.count !== rows.length) {
      // a collision rolls back both the inserts and the counter update.
      throw new Error("Agent message IDs or sequences are already in use");
    }

    await saveToolRecords(tx, {
      executionId,
      runId,
      agentInstanceId,
      messages,
      now,
    });

    return {
      agentInstanceId,
      replayed: false,
      messages: rows.map(({ id, sequence }) => ({
        id,
        sequence: sequence.toString(),
      })),
    };
  });
}
