import { withConversationLock, prisma } from "@repo/db";
import { enqueueAgentRun, getAgentQueue } from "@repo/redis";

const GRACE_PERIOD_MS = 60_000;
const SCAN_INTERVAL_MS = 30_000;
const BATCH_SIZE = 20;
const MAX_RECOVERIES = 2;


export async function recoverQueuedRuns() {
  const now = Date.now();
  const eligible = {
    status: "QUEUED" as const,
    startedAt: null,
    finishedAt: null,
    cancelRequestedAt: null,
    createdAt: { lte: new Date(now - GRACE_PERIOD_MS) },
    // give the last reservation time to reach redis
    OR: [
      { recoveryCount: 0 },
      { updatedAt: { lte: new Date(now - SCAN_INTERVAL_MS) } },
    ],
  };

  let lastId: string | undefined;

  while (true) {
    const runs = await prisma.agentRun.findMany({
      where: {
        ...eligible,
        activeConversation: { isNot: null },
        ...(lastId ? { id: { gt: lastId } } : {}),
      },
      select: { id: true, conversationId: true, recoveryCount: true },
      orderBy: { id: "asc" },
      take: BATCH_SIZE,
    });

    if (runs.length === 0) return;

    const queue = await getAgentQueue();

    await Promise.all(
      runs.map(async ({ id, conversationId, recoveryCount }) => {
        try {
          const job = await queue.getJob(id);
          if (job && (await job.getState()) !== "failed") return;

          const exhausted = recoveryCount >= MAX_RECOVERIES;
          const reserved = await withConversationLock(conversationId, async (tx) => {
            const { count } = await tx.agentRun.updateMany({
              where: {
                ...eligible,
                id,
                conversationId,
                conversation: { activeRunId: id },
                // skip if another scan already took this attempt
                recoveryCount,
              },
              data: exhausted
                ? {
                    status: "FAILED",
                    finishedAt: new Date(),
                    error: "Worker could not start the run after repeated attempts",
                  }
                : { recoveryCount: { increment: 1 } },
            });

            if (count === 0) return false;
            if (!exhausted) return true;

            await tx.conversation.update({
              where: { id: conversationId, activeRunId: id },
              data: { activeRunId: null },
            });

            return false;
          });

          if (!reserved) return;

          if (job) {
            await job.retry();
          } else {
            await enqueueAgentRun({ runId: id, conversationId });
          }
        } catch (error) {
          console.error("Could not recover agent job", {
            runId: id,
            error: error instanceof Error ? error.name : "UnknownError",
          });
        }
      })
    );

    if (runs.length < BATCH_SIZE) return;
    lastId = runs.at(-1)?.id;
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














// export async function recoverQueuedRuns() {
//   const eligible = {
//     status: "QUEUED" as const,
//     startedAt: null,
//     finishedAt: null,
//     cancelRequestedAt: null,
//     createdAt: {
//       lte: new Date(Date.now() - GRACE_PERIOD_MS),
//     },
//   };

//   let lastId: string | undefined;

//   while (true) {
//     const runs = await prisma.agentRun.findMany({
//       where: {
//         ...eligible,
//         activeConversation: { isNot: null },
//         ...(lastId ? { id: { gt: lastId } } : {}),
//       },
//       select: {
//         id: true,
//         conversationId: true,
//         recoveryCount: true
//       },
//       orderBy: {
//         id: "asc",
//       },
//       take: BATCH_SIZE,
//     });

//     if (runs.length === 0) return;

//     const queue = await getAgentQueue();

//     await Promise.all(
//       runs.map(async ({ id }) => {
//         try {
//           const job = await queue.getJob(id);

//           // keave existing non-failed jobs alone.
//           if (job && (await job.getState()) !== "failed") {
//             return;
//           }

//           // recheck whether the run is still eligible.
//           const where = {
//             ...eligible,
//             id,
//             conversation: {
//               activeRunId: id,
//             },
//           };

//           const run = await prisma.agentRun.findFirst({
//             where,
//             select: {
//               conversationId: true,
//             },
//           });

//           if (!run) return;

//           const { conversationId } = run;

//           // case1: job is missing from Redis.
//           if (!job) {
//             await enqueueAgentRun({
//               runId: id,
//               conversationId,
//             });

//             return;
//           }

//           // case2: job failed but retries are available.
//           if (job.attemptsMade < MAX_RECOVERIES) {
//             await job.retry(); //moves the existing failed job back into the waiting queue
//             return;
//           }

//           // case3: all attempts have been exhausted.
//           await withConversationLock(
//             conversationId,
//             async (tx) => {
//               const { count } = await tx.agentRun.updateMany({
//                 where: {
//                   ...where,
//                   conversationId,
//                 },
//                 data: {
//                   status: "FAILED",
//                   finishedAt: new Date(),
//                   error: "Worker could not start the run after repeated attempts",
//                 },
//               });

//               if (count === 0) return;

//               await tx.conversation.update({
//                 where: {
//                   id: conversationId,
//                   activeRunId: id,
//                 },
//                 data: {
//                   activeRunId: null,
//                 },
//               });
//             }
//           );
//         } catch (error) {
//           console.error("Could not recover agent job", {
//             runId: id,
//             error: error instanceof Error
//               ? error.name
//               : "UnknownError",
//           });
//         }
//       })
//     );

//     if (runs.length < BATCH_SIZE) return;

//     lastId = runs.at(-1)?.id;
//   }
// }




//export const recoverQueuedRuns = async () => {
//   const eligible = {
//     status: "QUEUED" as const,
//     startedAt: null,
//     cancelRequestedAt: null,
//     createdAt: {
//       lte: new Date(Date.now() - GRACE_PERIOD_MS)
//     }
//   }

//   let lastId: string | undefined;

//   while(true){
//     const runs  = await prisma.agentRun.findMany({
//       where:{
//         ...eligible,
//         activeConversation: {
//           isNot: null,
//         },
//         ...(lastId ? { id: { gt: lastId } } : {})
//       },
//       select:{
//         id: true,
//       },
//       orderBy:{
//         id:"asc"
//       },
//       take: BATCH_SIZE
//     });

//     if(runs.length === 0) return;

//     const queue = await getAgentQueue();

//     //check and recover the missing job 

//     await Promise.all(
//       runs.map(async ({id}) => {
//         try {
//           const job = await queue.getJob(id)

//           if(job) return;

//           const run = await prisma.agentRun.findFirst({
//             where:{
//               ...eligible,
//               id,
//               conversation: {
//                 activeRunId: id,
//               }
//             },
//             select: {
//               conversationId: true
//             }
//           });


//           if(!run) return;

//           await enqueueAgentRun({
//             runId: id,
//             conversationId: run.conversationId
//           })
//         } catch (error) {
//           console.error("Could not recover agent job", {
//             runId: id,
//             error: error instanceof Error ? error.name : "UnknownError",
//           });
//         }
//       })
//     )

//     if(runs.length < BATCH_SIZE){
//        return; 
//       }

//       lastId = runs.at(-1)?.id;
//     }
// }