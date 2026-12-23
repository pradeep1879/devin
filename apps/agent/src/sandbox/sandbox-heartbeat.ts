import { setTimeout as sleep } from "node:timers/promises";
import type { AgentRunJobData } from "@repo/redis";
import {
  touchSandbox,
} from "./sandbox-client";
import { SandboxRequestError } from "./sandbox-request-error";


const HEARTBEAT_MS = 5 * 60_000;
const RETRY_MS = 30_000;
const MAX_UNCONFIRMED_MS = 25 * 60_000;


export function startSandboxHeartbeat(
  data: AgentRunJobData,
  runSignal: AbortSignal
) {

  runSignal.throwIfAborted();

  // controls the agent execution
  const sandboxController = new AbortController();

  const signal = AbortSignal.any([
    runSignal,
    sandboxController.signal,
  ]);


  // controls the sandbox heartbeat and manual cleanup
  const stopController = new AbortController();

  const heartbeatSignal = AbortSignal.any([
    signal,
    stopController.signal,
  ]);


  async function loop() {

    let delay = HEARTBEAT_MS;

    const onTimeout = () =>
      sandboxController.abort(
        new Error("SANDBOX_HEARTBEAT_TIMEOUT")
      );

    // Start the initial 25-minute expiry timer
    let expiry = setTimeout(
      onTimeout,
      MAX_UNCONFIRMED_MS
    );

    try {

      while (!heartbeatSignal.aborted) {

        // Wait before sending the next heartbeat
        await sleep(delay, undefined, {
          signal: heartbeatSignal,
        });

        const renewed = await tryRenew(
          data,
          heartbeatSignal
        );

        if (renewed) {

          // Successful renewal
          delay = HEARTBEAT_MS;

          // Reset the expiry timer
          clearTimeout(expiry);

          expiry = setTimeout(
            onTimeout,
            MAX_UNCONFIRMED_MS
          );

        } else {

          // temporary failure, retry after 30 seconds
          delay = RETRY_MS;

        }
      }

    } catch (error) {

      // abort agent execution only on an actual failure
      if (!heartbeatSignal.aborted) {
        sandboxController.abort(error);
      }

    } finally {

      // clean up the expiry timer
      clearTimeout(expiry);

    }
  }


  // atart the heartbeat in the background
  const finished = loop();


  function stop() {
    stopController.abort();
    return finished;
  }


  return {
    signal,
    stop,
  };
}


// handle sandbox renewal and classify errors
async function tryRenew(
  data: AgentRunJobData,
  signal: AbortSignal
): Promise<boolean> {

  try {

    await touchSandbox(data, signal);

    return true;

  } catch (error) {

    if (!(error instanceof SandboxRequestError)) {
      throw error;
    }

    const { status } = error;

    // sandbox no longer exists
    if (status === 410) {
      throw new Error("SANDBOX_LOST");
    }

    // run no longer owns the workspace
    if (status === 409) {
      throw new Error("RUN_INACTIVE");
    }

    // temporary errors that can be retried
    if(status === undefined || status === 408 || status === 429 || status >= 500){
      return false;
    }

    // other permanent errors
    throw error;
  }
}