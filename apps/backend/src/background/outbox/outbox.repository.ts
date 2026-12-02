import z from "zod";
import { ApiError } from "../../shared/errors/application-error";
import { prisma } from "../../infra/database/client.ts";
import { randomUUID } from "node:crypto";

export type ClaimedOutboxEvent = {
  id: string;
  type: string;
  aggregateId: string;
  payload:  unknown;
  status: "PROCESSING";
  attempts: number;
  lockToken:  string;
  lockedUntil: Date;
}

// temporarily reserve waiting outbox events
export async function claimOutboxBatch(
 options : {
  batchSize?: number,
  leaseMs?: number
 }
): Promise<ClaimedOutboxEvent[]> {
  const parsed = z.object({
    batchSize: z.number().int().min(1).max(100).default(10),
    leaseMs: z.number().int().min(1_000).max(300_000).default(60_000),
  }).safeParse(options)

  if(!parsed.success){
    throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid outbox claim options")
  }

  const { batchSize, leaseMs } = parsed.data
  const lockToken = randomUUID();

  return prisma.$queryRaw<ClaimedOutboxEvent[]> `
    WITH candidates AS (
      SELECT "id"
      FROM "OutboxEvent"
      WHERE "type" = 'agent.execution.requested'
        AND (
          (
            "status" = 'PENDING'
            AND "availableAt" <= CURRENT_TIMESTAMP
          )
          OR
          (
            "status" = 'PROCESSING'
            AND "lockedUntil" <= CURRENT_TIMESTAMP
          )
        )
      ORDER BY "availableAt", "createdAt", "id"
      LIMIT ${batchSize}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE "OutboxEvent" AS event
    SET
      "status" = 'PROCESSING',
      "lockToken" = ${lockToken},
      "lockedUntil" =
        CURRENT_TIMESTAMP + (${leaseMs}::int * INTERVAL '1 millisecond'),
      "attempts" = event."attempts" + 1
    FROM candidates
    WHERE event."id" = candidates."id"
    RETURNING
      event."id",
      event."type",
      event."aggregateId",
      event."payload",
      event."status",
      event."attempts",
      event."lockToken",
      event."lockedUntil"
  `;

}

// record that delivery to the queue succeeded
export async function markOutboxPublished(
  eventId: string,
  lockToken: string,
): Promise<boolean> {
  const parsed = z
    .object({
      eventId: z.string().uuid("Invalid outbox event ID"),
      lockToken: z.string().uuid("Invalid outbox lock token"),
    })
    .safeParse({ eventId, lockToken });

  if (!parsed.success) {
    throw new ApiError(
      400,
      parsed.error.issues[0]?.message ?? "Invalid publication details",
    );
  }

  const updatedCount = await prisma.$executeRaw`
    UPDATE "OutboxEvent"
    SET
      "status" = 'PUBLISHED',
      "publishedAt" = CURRENT_TIMESTAMP,
      "lockToken" = NULL,
      "lockedUntil" = NULL,
      "lastError" = NULL
    WHERE "id" = ${parsed.data.eventId}
      AND "status" = 'PROCESSING'
      AND "lockToken" = ${parsed.data.lockToken}
      AND "lockedUntil" > CURRENT_TIMESTAMP
  `;

  return updatedCount === 1;
}


// record an error and schedule a retry or mark failure
export async function recordOutboxFailure(
  eventId: string,
  lockToken: string,
  error: unknown,
  options: {
    maxAttempts?: number;
    retryable?: boolean;
  } = {},
): Promise<boolean> {
  const parsed = z
    .object({
      eventId: z.string().uuid("Invalid outbox event ID"),
      lockToken: z.string().uuid("Invalid outbox lock token"),
      maxAttempts: z.number().int().min(1).max(100).default(10),
      retryable: z.boolean().default(true),
    })
    .safeParse({ ...options, eventId, lockToken });

  if (!parsed.success) {
    throw new ApiError(
      400,
      parsed.error.issues[0]?.message ?? "Invalid failure details",
    );
  }

  const event = await prisma.outboxEvent.findFirst({
    where: {
      id: parsed.data.eventId,
      status: "PROCESSING",
      lockToken: parsed.data.lockToken,
    },
    select: {
      attempts: true,
    },
  });

  if (!event) {
    return false;
  }

  const terminal =
    !parsed.data.retryable ||
    event.attempts >= parsed.data.maxAttempts;

  const nextStatus = terminal ? "FAILED" : "PENDING";

  const exponent = Math.min(Math.max(event.attempts - 1, 0), 16);
  const retryDelayMs = Math.min(60_000, 1_000 * 2 ** exponent);

  const errorMessage =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "Unknown outbox publication error";

  const updatedCount = await prisma.$executeRaw`
    UPDATE "OutboxEvent"
    SET
      "status" = ${nextStatus}::"OutboxEventStatus",
      "lastError" = ${errorMessage.slice(0, 2000)},
      "availableAt" = CASE
        WHEN ${terminal} THEN "availableAt"
        ELSE CURRENT_TIMESTAMP
          + (${retryDelayMs}::int * INTERVAL '1 millisecond')
      END,
      "publishedAt" = NULL,
      "lockToken" = NULL,
      "lockedUntil" = NULL
    WHERE "id" = ${parsed.data.eventId}
      AND "status" = 'PROCESSING'
      AND "lockToken" = ${parsed.data.lockToken}
      AND "lockedUntil" > CURRENT_TIMESTAMP
  `;

  return updatedCount === 1;
}

