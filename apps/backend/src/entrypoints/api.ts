import { prisma } from "@repo/db";
import { app } from "../app";
import { env } from "../config/env";
import { startRunRecovery } from "../recovery/run-recovery";


const server = app.listen(env.port, () => {
  console.log(`Cloud Agent API listening on port ${env.port}`);
  startRunRecovery();
});

async function shutdown() {
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
