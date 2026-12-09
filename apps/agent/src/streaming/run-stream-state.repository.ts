
import { prisma } from "@repo/db";

export function getRunStreamState(runId: string) {
  return prisma.agentRun.findUnique({
    where: { id: runId },
    select: {
      status: true,
      waitingReason: true,
      finalMessageId: true,
      errorCode: true,
    },
  });
}