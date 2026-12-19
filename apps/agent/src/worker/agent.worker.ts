import { AGENT_QUEUE_NAME, createRedisConnection, type AgentRunJobData } from '@repo/redis'
import { Worker } from 'bullmq'

export const startAgentWorker = async (
  processAgentRun: (data: AgentRunJobData) => Promise<void>
) => {
  if(typeof processAgentRun !== "function"){
    throw new Error("A valid function is required to start the worker")
  }
  const connection =  createRedisConnection("worker")

  const worker = new Worker(
    AGENT_QUEUE_NAME, 
    async (job) => {

      const { runId, conversationId } = job.data ?? {}

      console.log("agent worker job", job);
      if(job.name !== "execute" || typeof runId !== "string" ||
          !runId.trim() || typeof conversationId !== "string" || !conversationId.trim()
       ){
        throw new Error("Job data is not valid")
       }

       await processAgentRun({
        runId, 
        conversationId
      })

    }, {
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

    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown)

    worker.once("closed", () => {
      process.once("SIGINT", shutdown)
      process.once("SIGTERM", shutdown)
      worker.disconnect();
    })
  }

  return worker;
}
