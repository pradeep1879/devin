import { prisma } from "@repo/db";
import { closeAgentQueue } from "@repo/redis";

import { app } from "../app";
import { env } from "../config/env";

import { startRunRecovery } from "../recovery/run-recovery";
import { startSandboxCleanup } from "../modules/sandbox/sandbox.cleanup";


const server = app.listen(env.port, () => {
  console.log(`Cloud Agent API listening on port ${env.port}`);

  const stopRunRecovery = startRunRecovery();

  const stopSandboxCleanup = startSandboxCleanup();


  function shutdown() {
  if (!server.listening) return;

  stopRunRecovery();
  stopSandboxCleanup();

  server.close(async () => {
    const results = await Promise.allSettled([
      closeAgentQueue(),
      prisma.$disconnect(),
    ]);

    for (const result of results) {
      if (result.status === "rejected") {
        console.error("API shutdown failed", result.reason);

        process.exitCode = 1;
      }
    }
  });
}


  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
});