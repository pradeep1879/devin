import { Sandbox, SandboxNotFoundError, type SandboxApiOpts } from "e2b";
import { z } from "zod";

import { env } from "../config/env.ts";
import { prisma } from "../infra/database/client.ts";
import { ApiError } from "../shared/errors/application-error.ts";

type Transaction = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

const cleanupIdsSchema = z.object({
  executionId: z.uuid(),
  workspaceId: z.uuid(),
});

type CleanupIds = z.infer<typeof cleanupIdsSchema>;

async function lockExpiredWorkspace(tx: Transaction, ids: CleanupIds) {
  const { executionId, workspaceId } = ids;

  // use the same execution-then-workspace lock order as sandbox stop.
const [execution] = await tx.$queryRaw<Array<{conversationId: string;leaseToken: bigint;leaseExpiresAt: Date | null;startedAt: Date | null;}>>`
    SELECT e."conversationId", e."leaseToken", e."leaseExpiresAt", e."startedAt"
    FROM "AgentExecution" AS e
    JOIN "Conversation" AS c ON c."id" = e."conversationId"
    JOIN "AgentRun" AS r ON r."id" = e."runId"
    WHERE e."id" = ${executionId}
      AND e."workspaceId" = ${workspaceId}
      AND e."parentExecutionId" IS NULL
      AND e."status" = 'RUNNING'
      AND c."activeRunId" = e."runId"
      AND r."status" = 'RUNNING'
      AND r."cancelRequestedAt" IS NULL
    FOR UPDATE OF e
  `;

  if (!execution?.leaseExpiresAt || !execution.startedAt) return null;

  const [workspace] = await tx.$queryRaw<Array<{activeWriterExecutionId: string | null;writeLeaseToken: bigint;writeLeaseExpiresAt: Date | null;}>>`
    SELECT "activeWriterExecutionId", "writeLeaseToken", "writeLeaseExpiresAt"
    FROM "Workspace"
    WHERE "id" = ${workspaceId} AND "conversationId" = ${execution.conversationId}
    FOR UPDATE
  `;

  if (!workspace) return null;

  const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`
    SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
  `;
  if (!clock) throw new Error("Could not read the database clock");

  if (execution.leaseExpiresAt > clock.now) return null;

  if (
    workspace.activeWriterExecutionId !== null &&
    (
      workspace.activeWriterExecutionId !== executionId ||
      !workspace.writeLeaseExpiresAt ||
      workspace.writeLeaseExpiresAt > clock.now
    )
  ) {
    return null;
  }

  return {
    activeWriterExecutionId: workspace.activeWriterExecutionId,
    writeLeaseToken: workspace.writeLeaseToken,
    executionLeaseToken: execution.leaseToken,
    startedAt: execution.startedAt,
    now: clock.now,
  };
}

async function getSandboxOrNull(sandboxId: string, options: SandboxApiOpts) {
  try {
    return await Sandbox.getInfo(sandboxId, options);
  } catch (error) {
    // only e2b's not-found response confirms the sandbox is gone.
    if (error instanceof SandboxNotFoundError) return null;
    throw error;
  }
}

export async function cleanupExpiredSandbox(input: CleanupIds & {
  signal: AbortSignal;
}): Promise<boolean> {
  const ids = cleanupIdsSchema.safeParse(input);
  if (!ids.success) throw new ApiError(400, "Invalid sandbox cleanup request");

  const { executionId, workspaceId } = ids.data;
  const { signal } = input;
  signal.throwIfAborted();

  const pendingSessions = {
    workspaceId,
    status: { notIn: ["STOPPED" as const, "EXPIRED" as const] },
  };

  const candidate = await prisma.$transaction(async (tx) => {
    const locked = await lockExpiredWorkspace(tx, ids.data);
    if (!locked) return null;

    const sessions = await tx.sandboxSession.findMany({
      where: pendingSessions,
      take: 2,
      select: {
        id: true,
        providerId: true,
        providerSandboxId: true,
        createdAt: true,
      },
    });

    const [session] = sessions;
    if (!session) return { session: null };

    // only target a reservation that belongs to this expired writer.
    if (
      sessions.length !== 1 ||
      locked.activeWriterExecutionId !== executionId ||
      session.providerId !== "E2B" ||
      session.createdAt < locked.startedAt
    ) {
      return null;
    }

    return {
      session,
      executionLeaseToken: locked.executionLeaseToken,
      writeLeaseToken: locked.writeLeaseToken,
    };
  });

  if (!candidate) return false;
  if (!candidate.session) return true;

  const { session } = candidate;
  const options = {
    apiKey: env.e2bApiKey,
    requestTimeoutMs: 10_000,
    retries: 0,
    debug: false,
    signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
  };

  const sameWriter = (locked: Awaited<ReturnType<typeof lockExpiredWorkspace>>) =>
    locked !== null &&
    locked.activeWriterExecutionId === executionId &&
    locked.executionLeaseToken === candidate.executionLeaseToken &&
    locked.writeLeaseToken === candidate.writeLeaseToken;

  let sandboxId = session.providerSandboxId;

  if (!sandboxId) {
    // creation may have succeeded before the worker saved the provider id.
    const list = Sandbox.list({
      apiKey: options.apiKey,
      query: { metadata: { sandboxSessionId: session.id } },
      limit: 2,
    });
    const matches = await list.nextItems(options);
    const [match] = matches;

    if (
      matches.length !== 1 ||
      list.hasNext ||
      match?.metadata.sandboxSessionId !== session.id
    ) {
      return false;
    }

    const foundId = match.sandboxId;
    options.signal.throwIfAborted();

    // save the id before killing it so a later retry can verify the same sandbox.
    const bound = await prisma.$transaction(async (tx) => {
      if (!sameWriter(await lockExpiredWorkspace(tx, ids.data))) return false;

      const updated = await tx.sandboxSession.updateMany({
        where: {
          ...pendingSessions,
          id: session.id,
          providerId: "E2B",
          providerSandboxId: null,
        },
        data: { providerSandboxId: foundId },
      });

      return updated.count === 1;
    });

    if (!bound) return false;
    sandboxId = foundId;
  }

  const info = await getSandboxOrNull(sandboxId, options);

  if (info) {
    if (
      info.sandboxId !== sandboxId ||
      info.metadata.sandboxSessionId !== session.id
    ) {
      return false;
    }

    options.signal.throwIfAborted();
    await Sandbox.kill(sandboxId, options);
    if (await getSandboxOrNull(sandboxId, options)) return false;
  }

  options.signal.throwIfAborted();

  return prisma.$transaction(async (tx) => {
    const locked = await lockExpiredWorkspace(tx, ids.data);
    if (!locked || !sameWriter(locked)) return false;

    // the provider call happened outside the transaction, so match the session again.
    await tx.sandboxSession.updateMany({
      where: {
        ...pendingSessions,
        id: session.id,
        providerId: "E2B",
        providerSandboxId: sandboxId,
      },
      data: {
        status: "STOPPED",
        stoppedAt: locked.now,
        lastActivityAt: locked.now,
      },
    });

    return (await tx.sandboxSession.count({ where: pendingSessions })) === 0;
  });
}