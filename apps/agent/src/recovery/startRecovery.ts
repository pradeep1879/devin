import { recoverExpiredRuns } from "./recoverExpiredRuns";

const SCAN_INTERVAL_MS = 30_000;

export function startRunRecovery() {
  let stopped = false;

  let timer: ReturnType<typeof setTimeout> | undefined;

  async function scan(): Promise<void> {
    try {
      await recoverExpiredRuns();
    } catch (error) {
      console.error("Expired run scan failed", { 
        error: error instanceof Error ? error.name : "UnknownError",
      });
    }

    if (!stopped) {
      timer = setTimeout(() => {
        currentScan = scan();
      }, SCAN_INTERVAL_MS);
    }
  }

  let currentScan = scan();

  return function stop() {
    stopped = true;

    if (timer !== undefined) {
      clearTimeout(timer);
    }

    return currentScan;
  };
}