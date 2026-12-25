import { prisma } from "./client";

export async function findUserRunStatus(
  userId: string,
  conversationId: string,
  runId: string
) {
  if (!userId || !conversationId || !runId) {
    return null;
  }

  const run = await prisma.agentRun.findFirst({
    where: {
      id: runId,

      conversationId,

      conversation: {
        project: {
          userId,
        },
      },
    },

    select: {
      id: true,
      status: true,
    },
  });

  if (!run) {
    return null;
  }

  return {
    runId: run.id,
    status: run.status,
  };
}