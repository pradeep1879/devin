import { app } from "./app.ts";
import { env } from "./config/env.ts";
import { connectDatabase, disconnectDatabase } from "./config/database.ts";
import { logger } from "./config/logger.ts";

async function start() {
  await connectDatabase();
  logger.info("PostgreSQL connection established");

  const server = app.listen(env.port, () => {
    logger.info({ port: env.port }, "Backend server started");
  });
  let shuttingDown = false;
  const shutdown = async (reason: string, exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ reason }, "Backend shutdown started");
    server.close(async (error) => {
      if (error) logger.error({ errorName: error.name }, "HTTP server close failed");
      await disconnectDatabase().catch((disconnectError) => {
        logger.error({ errorName: disconnectError instanceof Error ? disconnectError.name : "UnknownError" }, "Database disconnect failed");
        exitCode = 1;
      });
      process.exitCode = exitCode;
    });
  };

  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("uncaughtException", (error) => {
    logger.fatal({ errorName: error.name }, "Uncaught exception");
    void shutdown("uncaughtException", 1);
  });
  process.once("unhandledRejection", (reason) => {
    logger.fatal({ errorName: reason instanceof Error ? reason.name : "UnknownError" }, "Unhandled rejection");
    void shutdown("unhandledRejection", 1);
  });
}

void start().catch(async (error) => {
  logger.fatal({ errorName: error instanceof Error ? error.name : "UnknownError" }, "Backend startup failed");
  await disconnectDatabase().catch(() => undefined);
  process.exitCode = 1;
});
