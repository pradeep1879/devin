import type { Queue } from "bullmq";
import { claimOutboxBatch, markOutboxPublished, recordOutboxFailure, type ClaimedOutboxEvent } from "./outbox.repository";
import { enqueueAgentExecution, type AgentExecutionData } from "../../infra/queues/agent-execution.queue";
import z from "zod";
import { ApiError } from "../../shared/errors/application-error";
import { setTimeout as sleep } from "node:timers/promises";

export type DispatchOutboxResult =
  | "published"
  | "retry_scheduled"
  | "failed"
  | "claim_lost";

export type DispatchOutboxBatchResult = {
  claimed: number;
  published: number;
  retry_scheduled: number;
  failed: number;
  claim_lost: number;
  errors: number;
};

export async function dispatchOutboxEvent (
  event: ClaimedOutboxEvent, 
  queue: Queue<AgentExecutionData>,
  options: {
    maxAttempts?: number;
  } = {}
) : Promise<DispatchOutboxResult> {

  const parsedOptions = z.object({
    maxAttempts: z.number().int().min(1).max(100).default(10),
  }).safeParse(options)

  if(!parsedOptions.success){
    throw new ApiError(400, parsedOptions.error.issues[0]?.message ?? "Invalid dispatcher options")
  }

  const { maxAttempts } = parsedOptions.data;

  try {
    if(event.type !== "agent.execution.requested"){
      throw new ApiError(400, "Unsupported outbox event type")
    }
    if(event.attempts > maxAttempts){
      throw new ApiError(400, "Outbox publication attempt limit exceeded")
    }
    
    const parsedPayload = z.object({
      version: z.literal(1),
      executionId: z.string().uuid()
    }).safeParse(event.payload);

    if(!parsedPayload.success){
      throw new ApiError(400, "Invalid agent execution payload")
    }

    if (parsedPayload.data.executionId !== event.aggregateId) {
      throw new ApiError(
        400,
        "Outbox aggregate ID does not match its execution ID",
      );
    }

    await enqueueAgentExecution(
      queue,
      parsedPayload.data.executionId
    );
  } catch (error) {

    // record failure
     const retryable = !(
      error instanceof ApiError &&
      error.statusCode === 400
    );

    const recorded = await recordOutboxFailure(
      event.id,
      event.lockToken,
      error,
      { maxAttempts, retryable },
    );

    if (!recorded) {
      return "claim_lost";
    }

    if (!retryable || event.attempts >= maxAttempts) {
      return "failed";
    }

    return "retry_scheduled";
  }


  // mark outbox pulblished
  const published = await markOutboxPublished(
    event.id,
    event.lockToken,
  );

  return published ? "published" : "claim_lost";
}




export async function dispatchOutboxBatch(options: {
  queue: Queue<AgentExecutionData>;
  batchSize?: number;
  leaseMs?: number;
  maxAttempts?: number;
}): Promise<DispatchOutboxBatchResult> {
  const parsed = z
    .object({
      batchSize: z.number().int().min(1).max(10).default(10),
      leaseMs: z
        .number()
        .int()
        .min(10_000)
        .max(300_000)
        .default(60_000),
      maxAttempts: z.number().int().min(1).max(100).default(10),
    })
    .safeParse(options);

  if (!parsed.success) {
    throw new ApiError(
      400,
      parsed.error.issues[0]?.message ?? "Invalid batch options",
    );
  }

  const { batchSize, leaseMs, maxAttempts } = parsed.data;

  const summary: DispatchOutboxBatchResult = {
    claimed: 0,
    published: 0,
    retry_scheduled: 0,
    failed: 0,
    claim_lost: 0,
    errors: 0,
  };

  const events = await claimOutboxBatch({
    batchSize,
    leaseMs,
  });

  summary.claimed = events.length;

  const outcomes = await Promise.allSettled(
    events.map((event) =>
      dispatchOutboxEvent(event, options.queue, {
        maxAttempts,
      }),
    ),
  );

  for (const [index, outcome] of outcomes.entries()) {
    if (outcome.status === "fulfilled") {
      summary[outcome.value] += 1;
    } else {
      summary.errors += 1;

      console.error("Outbox event dispatch error", {
        eventId: events[index]?.id,
        message:
          outcome.reason instanceof Error
            ? outcome.reason.message
            : "Unknown dispatch error",
      });
    }
  }

  return summary;
}




export async function runOutboxDispatcher(options: {
  queue: Queue<AgentExecutionData>;
  signal: AbortSignal;
  batchSize?: number;
  leaseMs?: number;
  maxAttempts?: number;
  pollIntervalMs?: number;
  errorDelayMs?: number;
}): Promise<void> {

  const parsed = z.object({
      batchSize: z.number().int().min(1).max(10).default(10),
      leaseMs: z.number().int().min(10_000).max(300_000).default(60_000),
      maxAttempts: z.number().int().min(1).max(100).default(10),
      pollIntervalMs: z.number().int().min(100).max(60_000).default(1_000),
      errorDelayMs: z.number().int().min(1_000).max(60_000).default(5_000),
    }).safeParse(options);

  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid dispatcher loop options");
  }

  const { queue, signal } = options;

  const { batchSize,leaseMs,maxAttempts,pollIntervalMs,errorDelayMs } = parsed.data;

  while (!signal.aborted) {
    let waitMs = 0;

    try {
      const summary = await dispatchOutboxBatch({ queue, batchSize, leaseMs, maxAttempts });

      if(summary.claimed > 0){
        console.info("Outbox batch processed", summary);
      }

      if(summary.errors > 0 || summary.retry_scheduled > 0){
        waitMs = errorDelayMs;
      } else if (
        summary.claimed === 0 ||
        summary.claim_lost > 0
      ){
        waitMs = pollIntervalMs;
      }
    } catch (error) {
      // nvalid configuration should stop the process,
      // rather than being retried forever.
      if(error instanceof ApiError && error.statusCode === 400
      ){ 
        throw error;
      }

      console.error(
        "Outbox dispatcher batch failed:",
        error instanceof Error
          ? error.message
          : "Unknown batch error",
      );

      waitMs = errorDelayMs;
    }

    if(signal.aborted){
      break;
    }

    if(waitMs > 0){
      try {
        await sleep(waitMs, undefined, { signal });
      } catch (error) {
        if(signal.aborted && error instanceof Error && error.name === "AbortError"){
          break;
        }

        throw error;
      }
    }
  }
}