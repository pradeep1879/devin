import type { Prisma } from "@repo/db";
import { ApiError } from "../../../shared/errors/application-error";

const PREPARATION_TIMEOUT_MS = 10 * 60_000;

export async function recoverExpiredPreparation(
  tx: Prisma.TransactionClient,
  conversationId: string,
  preparationId: string | null
) {
  const cutoff = new Date(
    Date.now() - PREPARATION_TIMEOUT_MS
  );

  const { count } = await tx.sandboxSession.updateMany({
    where: {
      conversationId,
      preparationId,
      status: "CREATING",
      updatedAt: { lte: cutoff },
      conversation: {
        activeRunId: null
      }
    },
    data: {
      status: "FAILED",
      preparationId: null
    }
  });

  if (count === 0) {
    throw new ApiError(409, "Preview is being prepared. Please try again shortly.");
  }
}