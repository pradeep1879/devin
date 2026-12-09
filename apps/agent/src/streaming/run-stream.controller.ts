import { once } from "node:events";
import type { NextFunction, Request, Response } from "express";
import Redis from "ioredis";
import { z } from "zod";

import {
  readRunStreamEvents,
  type RunStreamEvent,
} from "./run-stream.repository.ts";
import { getRunStreamState } from "./run-stream-state.repository.ts";
import { verifyRunStreamToken } from "./run-stream-token.ts";

type RunState = NonNullable<Awaited<ReturnType<typeof getRunStreamState>>>;

type StreamEvent =
  | RunStreamEvent
  | { type: "cancelled" }
  | { type: "run.state"; status: "COMPLETED"; finalMessageId: null };

const MAX_STREAM_ID_PART = 18_446_744_073_709_551_615n;

function getTerminalEvent(state: RunState): StreamEvent | null {
  switch (state.status) {
    case "COMPLETED":
      return state.finalMessageId
        ? { type: "completed", finalMessageId: state.finalMessageId }
        : { type: "run.state", status: "COMPLETED", finalMessageId: null };
    case "FAILED":
      return { type: "failed", errorCode: state.errorCode ?? "EXECUTION_FAILED" };
    case "CANCELLED":
      return { type: "cancelled" };
    default:
      return null;
  }
}

export async function streamRunEventsController(
  request: Request<{ runId: string }>,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const abort = new AbortController();
  const { signal } = abort;
  let reader: Redis | undefined;

  const onClose = () => {
    abort.abort();
    reader?.disconnect();
  };

  response.once("close", onClose);

  async function writeFrame(frame: string) {
    signal.throwIfAborted();
    if (!response.write(frame)) {
      await once(response, "drain", { signal });
    }
  }

  function writeEvent(event: StreamEvent, id?: string) {
    const cursor = id ? `id: ${id}\n` : "";
    return writeFrame(
      `${cursor}event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
    );
  }

  try {
    const parsedRunId = z.uuid().safeParse(request.params.runId);
    if (!parsedRunId.success) {
      response.status(400).json({ message: "Invalid run ID" });
      return;
    }
    const runId = parsedRunId.data;

    const token = request.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token || !verifyRunStreamToken(token, runId)) {
      response.set("WWW-Authenticate", "Bearer");
      response.status(401).json({ message: "Invalid or expired stream token" });
      return;
    }

    let cursor = request.get("Last-Event-ID") || "0-0";
    if (
      !/^\d{1,20}-\d{1,20}$/.test(cursor) ||
      cursor.split("-").some((part) => BigInt(part) > MAX_STREAM_ID_PART)
    ) {
      response.status(400).json({ message: "Invalid Last-Event-ID" });
      return;
    }

    const initialState = await getRunStreamState(runId);
    if (signal.aborted) return;
    if (!initialState) {
      response.status(404).json({ message: "Run not found" });
      return;
    }

    const initialTerminal = getTerminalEvent(initialState);

    if (!initialTerminal) {
      const redisUrl = process.env.QUEUE_REDIS_URL?.trim();
      if (!redisUrl) {
        response.status(503).json({ message: "Run streaming is unavailable" });
        return;
      }

      reader = new Redis(redisUrl, {
        lazyConnect: true,
        connectTimeout: 5_000,
        commandTimeout: 12_000,
        retryStrategy: () => null,
      });
      await reader.connect();
    }

    if (signal.aborted) return;

    response.set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      "X-Accel-Buffering": "no",
    });
    response.flushHeaders();

    if (initialTerminal) {
      await writeEvent(initialTerminal);
      return;
    }

    while (reader && !signal.aborted) {
      const batch = await readRunStreamEvents(reader, runId, cursor);
      cursor = batch.lastEventId;

      for (const { id, event } of batch.events) {
        await writeEvent(event, id);
        if (event.type === "completed" || event.type === "failed") return;
      }

      if (batch.events.length === 0) {
        const state = await getRunStreamState(runId);
        if (!state || signal.aborted) return;

        const terminal = getTerminalEvent(state);
        if (terminal) {
          await writeEvent(terminal);
          return;
        }

        await writeFrame(": keepalive\n\n");
      }
    }
  } catch (error) {
    if (signal.aborted) return;

    if (!response.headersSent) {
      next(error);
      return;
    }

    console.error("Run event stream ended unexpectedly", error);
  } finally {
    response.off("close", onClose);
    reader?.disconnect();

    if (response.headersSent && !response.writableEnded && !response.destroyed) {
      response.end();
    }
  }
}