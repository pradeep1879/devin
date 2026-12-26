import { once } from "node:events";
import { prisma } from "@repo/db";
import express from "express";
import { startRunRecovery } from "./src/recovery/startRecovery";
import { createProcessAgentRun } from "./src/agent-run/processAgentRun";
import { startAgentWorker } from "./src/worker/agent.worker";
import { runAgentLoop } from "./src/agent-loop/runAgentLoop";
import {
  runStreamRouter,
  closeRunStreams,
} from "./src/streaming/streamRun";

const app = express();

app.use(express.json());

app.use("/api/v1/conversations", runStreamRouter);

app.get("/health", (req, res) => {
  res.json({
    success: true,
    service: "agent-swarm",
    status: "healthy",
  });
});

const PORT = Number(process.env.PORT) || 3006;

app.post("/api/execute", (req, res) => {
  res.status(410).json({
    success: false,
    message: "Submit a conversation message to start a queued execution.",
  });
});



const server = app.listen(PORT);

await once(server, "listening");

const processAgentRun = createProcessAgentRun(runAgentLoop);

const worker = await startAgentWorker(processAgentRun);

const stopRecovery = startRunRecovery();

console.log(`Agent Swarm running on port ${PORT}`);
let shuttingDown = false;

async function shutdown() {
  if (shuttingDown) return;

  shuttingDown = true;

  try {
    const serverClosed = once(server, "close");

    server.close();
    closeRunStreams();

    const results = await Promise.allSettled([
      serverClosed,
      worker.close(),
      stopRecovery(),
    ]);

    await prisma.$disconnect();

    for(const result of results){
      if(result.status === "rejected"){
        console.error("Agent shutdown failed", result.reason)
        process.exitCode = 1;
      }
    }

  } catch (error) {
    console.error("Agent shutdown failed", error);
    process.exitCode = 1;

  } finally {
    process.off("SIGINT", shutdown);
    process.off("SIGTERM", shutdown);
  }
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);