import { prisma } from "../infra/database/client";
import { enqueueAgentRun, getAgentQueue } from "@repo/redis";

const GRACE_PERIOD_MS = 60_000;
const SCAN_INTERVAL_MS = 30_000;
const BATCH_SIZE = 20;

export const recoverQueuedRuns = async () => {
  const eligible = {
    status: "QUEUED" as const,
    startedAt: null,
    cancelRequestedAt: null,
    createdAt: {
      lte: new Date(Date.now() - GRACE_PERIOD_MS)
    }
  }

  let lastId: string | undefined;

  while(true){
    const runs  = await prisma.agentRun.findMany({
      where:{
        ...eligible,
        activeConversation: {
          isNot: null,
        },
        ...(lastId ? { id: { gt: lastId } } : {})
      },
      select:{
        id: true,
      },
      orderBy:{
        id:"asc"
      },
      take: BATCH_SIZE
    });

    if(runs.length === 0) return;

    const queue = await getAgentQueue();

    //check and recover the missing job 

    await Promise.all(
      runs.map(async ({id}) => {
        try {
          const job = await queue.getJob(id)

          if(job) return;

          const run = await prisma.agentRun.findFirst({
            where:{
              ...eligible,
              id,
              conversation: {
                activeRunId: id,
              }
            },
            select: {
              conversationId: true
            }
          });


          if(!run) return;

          await enqueueAgentRun({
            runId: id,
            conversationId: run.conversationId
          })
        } catch (error) {
          console.error("Could not recover agent job", {
            runId: id,
            error: error instanceof Error ? error.name : "UnknownError",
          });
        }
      })
    )

    if(runs.length < BATCH_SIZE){
       return; 
      }

      lastId: runs.at(-1)?.id;
    }
}


export function startRunRecovery() {
  let stopped = false;

  let timer: ReturnType<typeof setTimeout> | undefined;

  async function scan() {
    try {
      await recoverQueuedRuns();
    } catch (error) {
      console.error(
        "Run recovery failed",
        error instanceof Error ? error.name : "UnknownError"
      );
    }

    if (!stopped) {
      timer = setTimeout(scan, SCAN_INTERVAL_MS);
    }
  }

  void scan();

  return () => {
    stopped = true;

    if (timer) {
      clearTimeout(timer);
    }
  };
}