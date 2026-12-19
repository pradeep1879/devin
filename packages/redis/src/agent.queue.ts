import { once } from 'node:events'
import { createRedisConnection } from "./connection";
import { Queue } from 'bullmq';

export const AGENT_QUEUE_NAME = "agent-execution";

export type AgentRunJobData = {
  runId: string;
  conversationId: string;
};

export const openProducer = async () => {
  const connection =  createRedisConnection("producer");

  try {
    if(connection.status !== "ready"){
      await once(connection, "ready", {
        signal: AbortSignal.timeout(5_000)
      })
    }

    const queue = new Queue(
      AGENT_QUEUE_NAME,{
        connection,
        defaultJobOptions:{
          attempts: 1,
          removeOnComplete: 100, 
          removeOnFail: 100
        }
      }
    );

    queue.on("error", (error: Error) => {
      console.log(error.message)
    });

    await queue.waitUntilReady();
    return {
      queue,
      connection
    }
  } catch (error) {
    connection.disconnect();
    throw error;
  }
}


let producerPromise: ReturnType<typeof openProducer> | undefined;

export async function getAgentQueue() {
  if (producerPromise === undefined) {
    producerPromise = openProducer().catch((error) => {
      producerPromise = undefined;

      throw error;
    });
  }

  const producer = await producerPromise;

  return producer.queue;
}



export async function enqueueAgentRun({
  runId,
  conversationId,
}: AgentRunJobData) {
  const queue = await getAgentQueue();

  return queue.add(
    "execute",
    {
      runId,
      conversationId,
    },
    {
      jobId: runId,
    }
  );
}

export async function closeAgentQueue() {
  if (!producerPromise) return;

  const { queue, connection } = await producerPromise;

  producerPromise = undefined;

  try {
    await queue.close();
  } finally {
    connection.disconnect();
  }
}