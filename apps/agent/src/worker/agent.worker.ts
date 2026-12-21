import { AGENT_QUEUE_NAME, createRedisConnection, type AgentRunJobData } from '@repo/redis'
import { Worker } from 'bullmq'
import { claimAgentRun } from '../agent-run/agent-run.service'
import { startHeartbeat } from '../agent-run/heartbeat'
import { finalizeInterruptedRun } from '../agent-run/finalizeInterruptedRun'

export const startAgentWorker = async (
  processAgentRun: (data: AgentRunJobData, signal: AbortSignal) => Promise<"COMPLETED">,
) => {
  if(typeof processAgentRun !== "function"){
    throw new Error("A valid function is required to start the worker")
  }
  const connection =  createRedisConnection("worker")

  const worker = new Worker(AGENT_QUEUE_NAME, 
    async (job) => {
      const { runId, conversationId } = job.data ?? {}

      console.log("agent worker job", job);

      if(job.name !== "execute" || typeof runId !== "string" || !runId.trim() || typeof conversationId !== "string" || !conversationId.trim()){
        throw new Error("Job data is not valid")
       }

       const leaseExpiresAt = await claimAgentRun(job.data)

       if(!leaseExpiresAt) return;

       const heartbeat = startHeartbeat(job.data, leaseExpiresAt);

       try {
        heartbeat.assertActive();
        const result = await processAgentRun(job.data, heartbeat.signal)

        if (result !== "COMPLETED") {
          heartbeat.assertActive();
        }

       } catch(error) {

        const outcome = await finalizeInterruptedRun(job.data, {
            source: "worker", error, runSignal: heartbeat.signal,
          }
        );

        if(outcome === "CANCELLED") { return; }

        if(outcome === "SKIPPED") { throw new Error("LEASE_LOST"); }

        throw new Error("Agent execution failed");

       } finally {
        heartbeat.stop()
       }
    },
    {
      connection,
      concurrency: 2
    }
  );

  worker.on("ready", () => {
    console.log("Agent worker is ready")
  })

  worker.on("failed", (job, error) => {
    console.log("Agent worker is failed",{ 
      JobId: job?.id,
      error: error.name
      })
  })

  worker.on("error", (error) => {
    console.log("Agent worker error", error.message)
  });

  function shutdown() {
    worker.close().catch((error) => {
      console.error("Agent worker shoutdown failed:", error)
      process.exitCode = 1
    });
  }
  
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown)

    worker.once("closed", () => {
      process.once("SIGINT", shutdown)
      process.once("SIGTERM", shutdown)
      worker.disconnect();
    })
  

  return worker;
}
