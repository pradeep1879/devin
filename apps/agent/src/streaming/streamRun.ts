import { Router, type RequestHandler } from "express";
import { z } from "zod";

import { getAuthSession, requireAuth } from "../middleware/require-user";
import { getRunStatus } from "./getRunStatus";
import { getRunPreview, subscribeToRun } from "./runPreview";
import type { StreamEvent } from "./stream.types";


const POLL_MS = 15_000;

const clientOrigin = new URL(
  process.env.CLIENT_URL || "http://localhost:3000"
).origin;


const params = z.object({
  conversationId: z.string().uuid(),
  runId: z.string().uuid(),
});


const connections = new Set<() => void>();

let shuttingDown = false;


export function closeRunStreams() {
  shuttingDown = true;

  for (const close of connections) {
    close();
  }
}


const allowClient: RequestHandler = (req, res, next) => {
  const origin = req.get("origin");

  res.vary("Origin");

  if (origin && origin !== clientOrigin) {
    res.sendStatus(403);
    return;
  }

  res.set("Access-Control-Allow-Origin", clientOrigin);
  res.set("Access-Control-Allow-Credentials", "true");

  next();
};


export const runStreamRouter = Router();

runStreamRouter.get("/:conversationId/runs/:runId/stream", allowClient, requireAuth,

  async (req, res) => {
    const session = res.locals.authSession;

    const parsed = params.safeParse(req.params);

    if (!session) return res.sendStatus(401);

    if (!parsed.success) return res.sendStatus(400);

    const { conversationId, runId } = parsed.data;


    // closing this tab shouldn't stop the agent
    const controller = new AbortController();

    const { signal } = controller;

    let timer: ReturnType<typeof setTimeout> | undefined;

    let unsubscribe: (() => void) | undefined;


    function close() {
      if (signal.aborted) return;

      controller.abort();

      clearTimeout(timer);

      unsubscribe?.();

      connections.delete(close);

      if (!res.destroyed && !res.writableEnded) {
        res.end();
      }
    }


    if (res.destroyed) return;

    res.once("close", close);

    res.once("error", close);


    // check who owns the run before sending anything
    let first;

    try {
      first = await getRunStatus(
        session,
        conversationId,
        runId,
        signal
      );

    } catch (error) {
      if (signal.aborted) return;

      throw error;
    }


    if (signal.aborted) return;

    if (!first) return res.sendStatus(404);

    if (shuttingDown) return res.sendStatus(503);


    connections.add(close);


    res.set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      "X-Accel-Buffering": "no",
    });

    res.flushHeaders();


    let status = first.status;

    const sessionId = session.session.id;

    let expiresAt = session.session.expiresAt.getTime();


    function write(frame: string) {
      if (signal.aborted) return;

      // if the browser falls behind, let it reconnect for the latest preview
      if (
        Date.now() >= expiresAt ||
        res.writableLength > 1_000_000
      ) {
        return close();
      }

      try {
        res.write(frame);
      } catch {
        close();
      }
    }


    function send(event: StreamEvent) {
      write(
        `event: ${event.event}\ndata: ${JSON.stringify(event.data)}\n\n`
      );

      if (event.event === "status") {
        status = event.data.status;

        if (status !== "QUEUED" && status !== "RUNNING") {
          close();
        }
      }
    }


    send({
      event: "status",
      data: first,
    });

    if (signal.aborted) return;


    unsubscribe = subscribeToRun(runId, send);


    // the agent may have written a few words before we connected
    const preview = getRunPreview(runId);

    if (preview) {
      send({
        event: "preview",
        data: preview,
      });
    }


    // the backend can cancel a queued run before the worker even sees it
    const headers = new Headers({
      cookie: req.get("cookie") ?? "",
    });


    async function poll() {
      try {
        // they might've signed out in another tab
        const current = await getAuthSession(headers);

        if (
          signal.aborted ||
          !current ||
          current.session.id !== sessionId
        ) {
          return close();
        }

        expiresAt = current.session.expiresAt.getTime();


        const latest = await getRunStatus(
          current,
          conversationId,
          runId,
          signal
        );

        if (!latest || signal.aborted) {
          return close();
        }


        // the worker might've started the run while we were waiting on the db
        if (
          latest.status !== status &&
          latest.status !== "QUEUED"
        ) {
          send({
            event: "status",
            data: latest,
          });

        } else {
          // keep the connection open while the agent is quiet
          write(": keep-alive\n\n");
        }


        if (!signal.aborted) {
          timer = setTimeout(poll, POLL_MS);
        }

      } catch {
        close();
      }
    }


    if (!signal.aborted) {
      timer = setTimeout(poll, POLL_MS);
    }
  }
);