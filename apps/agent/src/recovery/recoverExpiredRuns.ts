import { prisma } from "@repo/db";
import { recoverExpiredRun } from "./recoverExpiredRun";
const BATCH_SIZE = 20;

export async function recoverExpiredRuns(): Promise<void> {
  const cutoff = new Date();

  let lastId: string | undefined;

  while (true) {
    const runs = await prisma.agentRun.findMany({
      where: {
        status: "RUNNING",
        finishedAt: null,

        leaseExpiresAt: {
          lte: cutoff,
        },

        activeConversation: {
          isNot: null,
        },

        ...(lastId ? { id: { gt: lastId } } : {}),
      },

      select: {
        id: true,
        conversationId: true,
      },

      orderBy: {
        id: "asc",
      },

      take: BATCH_SIZE,
    });

    for (const run of runs) {
      try {
        await recoverExpiredRun({
          runId: run.id,
          conversationId: run.conversationId,
        });
      } catch (error) {
        console.error("Could not recover expired run", {
          runId: run.id, error: error instanceof Error ? error.name : "UnknownError",
        });
      }
    }

    if (runs.length < BATCH_SIZE) return;

    lastId = runs.at(-1)?.id;
  }
}