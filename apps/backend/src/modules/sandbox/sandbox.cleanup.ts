import { cleanupIdleSandboxes } from "./sandbox.service";

const CLEANUP_INTERVAL_MS = 60 * 1000;

let isCleaning = false;

export function startSandboxCleanup() {
  const timer = setInterval(async () => {
    if (isCleaning) return;

    isCleaning = true;

    try {
      await cleanupIdleSandboxes();
    } catch (error) {
      console.error("Sandbox cleanup failed:", error);
    } finally {
      isCleaning = false;
    }
  }, CLEANUP_INTERVAL_MS);

  return () => clearInterval(timer);
}