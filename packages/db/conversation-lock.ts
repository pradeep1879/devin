import { prisma } from "./client";
import type { Prisma } from "./generated/prisma/client";

export async function withConversationLock<T>(
  conversationId: string,
  work: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id"
        FROM "Conversation"
        WHERE "id" = ${conversationId}
        FOR UPDATE
      `;

      if (rows.length === 0) {
        throw new Error("Conversation not found");
      }

      return await work(tx);
    },
    {
      maxWait: 10_000,
      timeout: 120_000,
    }
  );
}