import type { Transaction } from "../infra/database/transaction.ts";

export async function lockExecutionConversation(
  tx: Transaction,
  executionId: string,
) {
  const [conversation] = await tx.$queryRaw<
    Array<{ id: string; activeRunId: string | null }>
  >`
      SELECT c."id", c."activeRunId"
      FROM "Conversation" AS c
      INNER JOIN "AgentExecution" AS e ON e."conversationId" = c."id"
      WHERE e."id" = ${executionId}
      FOR UPDATE OF c
    `;
  return conversation;
}

export async function lockExecution(tx: Transaction, executionId: string) {
  await tx.$queryRaw`
    SELECT "id" FROM "AgentExecution" WHERE "id" = ${executionId} FOR UPDATE
  `;
}

export async function databaseNow(tx: Pick<Transaction, "$queryRaw">) {
  const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`
      SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
    `;
  if (!clock) throw new Error("Could not read the database clock");
  return clock.now;
}

export async function lockWorkspace(tx: Transaction, workspaceId: string) {
  await tx.$queryRaw`
    SELECT "id" FROM "Workspace" WHERE "id" = ${workspaceId} FOR UPDATE
  `;
}
