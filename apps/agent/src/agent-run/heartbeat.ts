import type { AgentRunJobData } from "@repo/redis";
import { renewRunLease } from "./agent-run.service";

const HEARTBEAT_MS = 20_000;
const RETRY_MS = 5_000;

export function startHeartbeat(
  data: AgentRunJobData,
  leaseExpiresAt: Date
) {
  const controller = new AbortController();

  let deadline = leaseExpiresAt.getTime();

  let stopped = false;

  let nextBeat: ReturnType<typeof setTimeout> | undefined; // call renewrunlease after 20 seconds
  let expiry: ReturnType<typeof setTimeout> | undefined; // abort the agent when its confirmed lease expires

  function stop() {
    stopped = true;

    if (nextBeat) clearTimeout(nextBeat);
    if (expiry) clearTimeout(expiry);
  }

  function abort(reason: "CANCEL_REQUESTED" | "LEASE_LOST"){
    stop();

    controller.abort(new Error(reason));
  }

  function isActive() {
    if (!stopped && Date.now() >= deadline) {
      abort("LEASE_LOST");
    }

    return !stopped;
  }

  function schedule() {
    if (!isActive()) return;

    if (expiry) clearTimeout(expiry);

    const remaining = deadline - Date.now();

    expiry = setTimeout(() => {
      abort("LEASE_LOST");
    }, remaining);

    nextBeat = setTimeout(beat, Math.min(HEARTBEAT_MS, remaining / 2));
  }

  async function beat() {
    if (!isActive()) return;

    try {
      const result = await renewRunLease(data);

      if (!isActive()) return;

      if (result.status !== "RENEWED") {
        abort(result.status);
        return;
      }

      deadline = result.leaseExpiresAt.getTime();

      schedule();
    } catch (error) {
      if (!isActive()) return;

      console.error("Could not renew agent lease", {
        runId: data.runId,
        error: error instanceof Error ? error.name : "UnknownError"});

      if (Date.now() + RETRY_MS < deadline) {
        nextBeat = setTimeout(beat, RETRY_MS);
      }
    }
  }

  schedule();

  return {
    signal: controller.signal,
    stop,

    assertActive() {
      isActive();
      controller.signal.throwIfAborted();
    },
  };
}