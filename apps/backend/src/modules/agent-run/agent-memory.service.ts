import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

import { prisma } from "../../infra/database/client.ts";
import { ApiError } from "../../shared/errors/application-error.ts";
import { renewExecutionLeaseSchema } from "./execution.validation.ts";

const appendAgentMessagesSchema = renewExecutionLeaseSchema.extend({
  messages: z.array(z.object({
    id: z.uuid(),
    role: z.enum(["SYSTEM", "USER", "ASSISTANT", "TOOL"]),
    kind: z.enum([
      "INSTRUCTION",
      "TEXT",
      "TOOL_CALL",
      "TOOL_RESULT",
      "DELEGATION_RESULT",
    ]),
    content: z.record(z.string(), z.json()),
  })).min(1).max(64),
});


const upsertAgentMemorySchema = renewExecutionLeaseSchema.extend({
  memoryId: z.uuid(),
  key: z.string().trim().min(1).max(128),
  kind: z.enum(["FACT", "DECISION", "CONSTRAINT", "PROGRESS", "LESSON"]),
  content: z.string().trim().min(1).max(4_000),
  importance: z.int32().default(0),
  sourceMessageId: z.uuid().nullable().default(null),
  expiresAt: z.iso.datetime({ offset: true })
    .transform((value) => new Date(value))
    .nullable()
    .default(null),
});

const MAX_MEMORY_NOTES = 12;
const MAX_MEMORY_CHARS = 6_000;



export async function appendAgentMessages(input: unknown) {
  const parsed = appendAgentMessagesSchema.safeParse(input);
  if (!parsed.success) {
    throw new ApiError(
      400,
      parsed.error.issues[0]?.message ?? "Invalid agent messages",
    );
  }

  const { executionId, workerId, leaseToken, messages } = parsed.data;
  const messageIds = messages.map(({ id }) => id);
  if (new Set(messageIds).size !== messageIds.length) {
    throw new ApiError(400, "Agent message IDs must be unique within a batch");
  }

  return prisma.$transaction(async (tx) => {
    // use the same lock order as completion so the run can't end mid-write.
    const [conversation] = await tx.$queryRaw<Array<{ activeRunId: string | null }>>`
      SELECT c."activeRunId"
      FROM "Conversation" AS c
      JOIN "AgentExecution" AS e ON e."conversationId" = c."id"
      WHERE e."id" = ${executionId}
      FOR UPDATE OF c
    `;

    if (!conversation?.activeRunId) {
      throw new ApiError(409, "Execution no longer belongs to an active run");
    }

    await tx.$queryRaw`
      SELECT "id" FROM "AgentExecution" WHERE "id" = ${executionId} FOR UPDATE
    `;

    // waiting for a lock can use up the lease, so read the clock here.
    const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`
      SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
    `;
    if (!clock) throw new Error("Could not read the database clock");

    const execution = await tx.agentExecution.findFirst({
      where: {
        id: executionId,
        runId: conversation.activeRunId,
        workerId,
        leaseToken,
        status: "RUNNING",
        leaseExpiresAt: { gt: clock.now },
        run: { status: "RUNNING", cancelRequestedAt: null },
      },
      select: { agentInstanceId: true },
    });

    if (!execution) {
      throw new ApiError(409, "Execution lease is no longer active");
    }

    const { agentInstanceId } = execution;
    const existing = await tx.agentMessage.findMany({
      where: { agentInstanceId, executionId, id: { in: messageIds } },
      orderBy: { sequence: "asc" },
      select: { id: true, sequence: true, role: true, kind: true, content: true },
    });

    if (existing.length > 0) {
      // the worker may be retrying after the write went through.
      const savedMessages = existing.map(({ sequence, ...message }) => message);
      if (!isDeepStrictEqual(savedMessages, messages)) {
        throw new ApiError(409, "Agent message IDs conflict with saved messages");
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
      throw new ApiError(409, "Agent message IDs or sequences are already in use");
    }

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



export async function upsertAgentMemory(input: unknown) {
  const parsed = upsertAgentMemorySchema.safeParse(input);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid agent memory");
  }

  const { executionId, workerId, leaseToken, memoryId, ...note } = parsed.data;

  return prisma.$transaction(async (tx) => {
    // use the same lock order as transcript writes and completion.
    const [conversation] = await tx.$queryRaw<Array<{ activeRunId: string | null }>>`
      SELECT c."activeRunId"
      FROM "Conversation" AS c
      JOIN "AgentExecution" AS e ON e."conversationId" = c."id"
      WHERE e."id" = ${executionId}
      FOR UPDATE OF c
    `;

    if (!conversation?.activeRunId) {
      throw new ApiError(409, "Execution no longer belongs to an active run");
    }

    await tx.$queryRaw`
      SELECT "id" FROM "AgentExecution" WHERE "id" = ${executionId} FOR UPDATE
    `;

    // the lease may have expired while we waited for the locks.
    const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`
      SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
    `;
    if (!clock) throw new Error("Could not read the database clock");

    const execution = await tx.agentExecution.findFirst({
      where: {
        id: executionId,
        runId: conversation.activeRunId,
        workerId,
        leaseToken,
        status: "RUNNING",
        leaseExpiresAt: { gt: clock.now },
        run: { status: "RUNNING", cancelRequestedAt: null },
      },
      select: { agentInstanceId: true },
    });

    if (!execution) {
      throw new ApiError(409, "Execution lease is no longer active");
    }

    const { agentInstanceId } = execution;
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
        throw new ApiError(409, "Memory ID was already used for a different note");
      }

      // a late retry returns its own revision without replacing the newer note.
      return { memoryId, status, supersedesMemoryId, replayed: true };
    }

    if (note.expiresAt && note.expiresAt <= clock.now) {
      throw new ApiError(400, "Memory expiry must be in the future");
    }

    if (note.sourceMessageId) {
      const source = await tx.agentMessage.findFirst({
        where: { id: note.sourceMessageId, agentInstanceId },
        select: { id: true },
      });
      if (!source) {
        throw new ApiError(400, "Source message does not belong to this agent");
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
      throw new ApiError(409, "Agent memory conflicts with a saved note");
    }

    return { memoryId, status: "ACTIVE" as const, supersedesMemoryId, replayed: false };
  });
}



export async function loadAgentMemory(
  tx: Pick<typeof prisma, "agentMemory">,
  input: { agentInstanceId: string; now: Date },
) {
  const { agentInstanceId, now } = input;

  const notes = await tx.agentMemory.findMany({
    where: {
      agentInstanceId,
      status: "ACTIVE",
      OR: [
        { expiresAt: null },
        { expiresAt: { gt: now } },
      ],
    },
    orderBy: [
      { importance: "desc" },
      { updatedAt: "desc" },
      { id: "asc" },
    ],
    take: MAX_MEMORY_NOTES,
    select: { id: true, key: true, kind: true, content: true },
  });

  const selected: typeof notes = [];
  let remainingChars = MAX_MEMORY_CHARS;

  for (const note of notes) {
    const length = note.content.length + (note.key?.length ?? 0);

    // keep whole notes and leave room for smaller ones later in the list.
    if (length > remainingChars) continue;

    selected.push(note);
    remainingChars -= length;
  }

  return selected;
}