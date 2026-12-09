import type Redis from "ioredis";
import z from "zod";

const RUN_STREAM_PREFIX = "agent:run-stream";
const MAX_STREAM_EVENTS = 2_000;
const STREAM_TTL_SECONDS = 15 * 60;

const runStreamEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text.delta"), turnId: z.string(), text: z.string() }),
  z.object({ type: z.literal("text.reset"), turnId: z.string() }),
  z.object({ type: z.literal("waiting_for_approval"), approvalId: z.string() }),
  z.object({ type: z.literal("waiting_for_child") }),
  z.object({ type: z.literal("completed"), finalMessageId: z.string() }),
  z.object({ type: z.literal("failed"), errorCode: z.string() }),
]);

export type RunStreamEvent = z.infer<typeof runStreamEventSchema>;

export async function publishRunStreamEvent(
  redis: Redis,
  runId: string,
  event: RunStreamEvent,
): Promise<string> {
  const key = `${RUN_STREAM_PREFIX}:${runId}`;

  const results = await redis
    .multi()
    .xadd(
      key,
      "MAXLEN",
      "~",
      MAX_STREAM_EVENTS,
      "*",
      "event",
      JSON.stringify(event),
    )
    .expire(key, STREAM_TTL_SECONDS)
    .exec();

  if (!results) {
    throw new Error("Run stream transaction was aborted");
  }

  const [append, expiry] = results;
  if (append?.[0]) throw append[0];
  if (expiry?.[0]) throw expiry[0];

  const eventId = append?.[1];
  if (typeof eventId !== "string") {
    throw new Error("Redis did not return a run stream event ID");
  }

  return eventId;
}

export async function readRunStreamEvents(
  redis: Redis,
  runId: string,
  afterId = "0-0",
) {
  const key = `${RUN_STREAM_PREFIX}:${runId}`;
  const result = await redis.xread(
    "COUNT", 50,
    "BLOCK", 10_000,
    "STREAMS", key, afterId,
  );

  const entries = result?.[0]?.[1] ?? [];
  const events: Array<{ id: string; event: RunStreamEvent }> = [];

  for (const [id, fields] of entries) {
    const [name, value] = fields;
    if (name !== "event" || value === undefined) continue;

    let decoded: unknown;
    try {
      decoded = JSON.parse(value);
    } catch {
      continue;
    }

    const event = runStreamEventSchema.safeParse(decoded);
    if (event.success) {
      events.push({ id, event: event.data });
    }
  }

  return {
    events,
    lastEventId: entries.at(-1)?.[0] ?? afterId,
  };
}