import { Job, Queue } from 'bullmq'
import type Redis from "ioredis";
import z from 'zod';
import { ApiError } from '../../shared/errors/application-error';

export type AgentExecutionData = {
  version: 1,
  executionId: string
}


// create a bullmq queue object
export function createAgentExecutionQueue(
  connection: Redis
): Queue<AgentExecutionData>{
  const queue = new Queue<AgentExecutionData>("agent-execution", {
    connection,
    defaultJobOptions: {
      attempts: 1,
      removeOnComplete: {
        age: 24 * 60 * 60,
        count: 10_000
      },
      removeOnFail: {
        age: 7 * 60 * 60,
        count: 50_000
      }
    }
  });

  queue.on("error", (error: Error) => {
    console.error("Agent execution queue error: ", error.message)
  });

  return queue;
}


// add an execution job to that queue
export function enqueueAgentExecution(
  queue:Queue<AgentExecutionData>, 
  executionId: string
): Promise<Job<AgentExecutionData>> {
  const parsedId = z.string().uuid("Invalid executionId").safeParse(executionId);

  if(!parsedId.success){
    throw new ApiError(400, "Invalid executionId")
  }

  const job = queue.add("execute", {
    version: 1,
    executionId,
  },{
    jobId: parsedId.data
  }
);

  return job;
}