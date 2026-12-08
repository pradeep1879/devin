import { setTimeout as sleep } from "node:timers/promises";

import { renewExecutionLease } from "../execution/execution.service.ts";

const HEARTBEAT_INTERVAL_MS = 20_000;

export function startExecutionHeartbeat(input: {
  executionId: string;
  workerId: string;
  leaseToken: string;
}) {
  const { executionId, workerId, leaseToken } = input;

  // One signal stops the loop. The other warns the agent to stop working.
  const loopController = new AbortController();
  const workController = new AbortController();
  const loopSignal = loopController.signal;

  const heartbeatPromise = (async () => {
    try {
      while (!loopSignal.aborted) {
        // Wait between renewals so two heartbeats can't overlap.
        await sleep(HEARTBEAT_INTERVAL_MS, undefined, { signal: loopSignal });

        const { renewed } = await renewExecutionLease({
          executionId,
          workerId,
          leaseToken,
        });

        if (!renewed) {
          workController.abort(new Error("Execution lease lost"));
          return;
        }
      }
    } catch (error) {
      // Calling stop() cancels the timer as part of normal cleanup.
      if (loopSignal.aborted) {
        return;
      }

      // Stop the agent when we can't confirm it still owns the execution.
      workController.abort(
        error instanceof Error
          ? error
          : new Error("Execution heartbeat failed"),
      );
    }
  })();

  return {
    signal: workController.signal,
    stop: async (): Promise<void> => {
      loopController.abort();
      await heartbeatPromise;
    },
  };
}
