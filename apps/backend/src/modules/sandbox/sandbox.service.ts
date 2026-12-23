import { NotFoundError } from "e2b";
import { prisma } from "../../infra/database/client"
import { commitSandboxWorkspace, connectToSandbox, createSandbox, exportSandboxWorkspace, extendSandboxTimeout, killSandbox, pauseSandbox, restoreSandboxWorkspace, WORKSPACE_PATH } from "./sandbox.client";
import { withConversationLock } from "@repo/db";
import { ApiError } from "../../shared/errors/application-error";
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from "node:os";
import { uploadBundle } from "../project/project.storage";
import { randomUUID } from "node:crypto";
import type { Prisma } from "../../../../../packages/db/client";
import { reserveSandboxPreparation } from "./preparation/reserveSandboxPreparation";
import { prepareReservedSandbox, type PreparedSandbox } from "./preparation/prepareReservedSandbox";
import { completeSandboxPreparation } from "./preparation/completeSandboxPreparation";
import { failSandboxPreparation } from "./preparation/failSandboxPreparation";



const SANDBOX_IDLE_TIMEOUT_MS = 10 * 60 * 1000;



export async function prepareSandbox(
  conversationId: string,
  runId: string
) {

  // Phase A — Reserve preparation.

  const reservation = await reserveSandboxPreparation(
    conversationId,
    runId
  );

  let prepared: PreparedSandbox | undefined;


  try {

    // Phase B — Prepare the actual E2B sandbox.

    prepared = await prepareReservedSandbox(
      reservation
    );


    // Phase C — Publish the sandbox.

    await completeSandboxPreparation(
      conversationId,
      runId,
      reservation,
      prepared.sandboxId
    );


    return {
      sandboxId: prepared.sandboxId,
      workingDirectory: WORKSPACE_PATH,
    };

  } catch (error) {

    // Release the reservation and clean up unused resources.

    await failSandboxPreparation(
      conversationId,
      reservation.preparationId,
      prepared
    ).catch((cleanupError) => {
      console.error(
        "Sandbox cleanup failed",
        cleanupError
      );
    });

    throw error;
  }
}

export async function cleanupIdleSandboxes() {
  const cutoff = new Date(
    Date.now() - SANDBOX_IDLE_TIMEOUT_MS
  );

  const sessions = await prisma.sandboxSession.findMany({
    where: {
      status: "RUNNING",
      sandboxId: {
        not: null,
      },
      lastActivityAt: {
        lte: cutoff,
      },
      conversation: {
        activeRunId: null,
      },
    },
  });

  for (const session of sessions) {
    try {
      await withConversationLock(
        session.conversationId,
        async (tx) => {
          const current = await tx.sandboxSession.findFirst({
            where: {
              id: session.id,
              sandboxId: session.sandboxId,
              status: "RUNNING",
              lastActivityAt: {
                lte: cutoff,
              },
              conversation: {
                activeRunId: null,
              },
            },
          });

          if (!current?.sandboxId) return;

          try {
            const sandbox = await connectToSandbox(
              current.sandboxId
            );

            await pauseSandbox(sandbox);
          } catch (error) {
            if (!(error instanceof NotFoundError)) {
              throw error;
            }

            await tx.sandboxSession.update({
              where: {
                id: current.id,
              },
              data: {
                sandboxId: null,
                status: "TERMINATED",
              },
            });

            return;
          }

          await tx.sandboxSession.update({
            where: {
              id: current.id,
            },
            data: {
              status: "PAUSED",
            },
          });
        }
      );
    } catch (error) {
      console.error("Sandbox cleanup failed:", session.id);
    }
  }
}

export async function terminateSandbox(
  conversationId: string
) {
  await withConversationLock(conversationId, async (tx) => {
    const session = await tx.sandboxSession.findUnique({
      where: {
        conversationId,
      },
      include: {
        conversation: true,
      },
    });

    if (!session?.sandboxId) {
      return;
    }

    if (session.conversation.activeRunId) {
      throw new ApiError(400,"Cannot terminate an active sandbox");
    }

    try {
      await killSandbox(session.sandboxId);
    } catch (error) {
      if (!(error instanceof NotFoundError)) {
        throw error;
      }
    }

    await tx.sandboxSession.update({
      where: {
        id: session.id,
      },
      data: {
        sandboxId: null,
        status: "TERMINATED",
      },
    });
  });
}


export async function touchSandbox(
  conversationId: string,
  runId: string
) {
  await withConversationLock(conversationId, async (tx) => {
    const session = await tx.sandboxSession.findUnique({
      where: {
        conversationId,
      },
      include: {
        conversation: true,
      },
    });

    if(!session?.sandboxId ||session.status !== "RUNNING"){
      throw new ApiError(410, "Running sandbox not found");
    }

    if(session.conversation.activeRunId !== runId) {
      throw new ApiError(409, "Run is no longer active");
    }

    try {
      const sandbox = await connectToSandbox(session.sandboxId);

      await extendSandboxTimeout(sandbox);

    } catch (error) {
      if (error instanceof NotFoundError) {
        throw new ApiError(410, "Sandbox no longer exists");
      }

      throw error;
    }

    await tx.sandboxSession.update({
      where: {
        id: session.id,
      },
      data: {
        lastActivityAt: new Date(),
      },
    });
  });
}


export async function releaseSandbox(
  conversationId: string,
  runId: string
) {
  await withConversationLock(conversationId, async (tx) => {
    await tx.sandboxSession.updateMany({
      where: {
        conversationId,
        status: "RUNNING",
        conversation: {
          activeRunId: runId,
        },
      },
      data: {
        lastActivityAt: new Date(),
      },
    });
  });
}


export async function saveSandboxWorkspace(
  conversationId: string,
  runId: string
) {

  // shared validation for both phases.
  function activeWorkspace(
    sandboxId?: string
  ): Prisma.ConversationWhereInput {
    return {
      id: conversationId,
      activeRunId: runId,

      activeRun: {
        is: {
          conversationId,
          status: "RUNNING",
          startedAt: { not: null },
          finishedAt: null,
          cancelRequestedAt: null,
          leaseExpiresAt: { gt: new Date() },
        },
      },

      sandbox: {
        is: {
          status: "RUNNING",
          sandboxId: sandboxId ?? { not: null },
        },
      },
    };
  }


  //phase A = validate and read the current workspace.

  const before = await withConversationLock(
    conversationId,
    (tx) =>
      tx.conversation.findFirst({
        where: activeWorkspace(),

        select: {
          projectId: true,
          branchName: true,
          currentCommit: true,
          storageKey: true,

          sandbox: {
            select: {
              sandboxId: true,
            },
          },
        },
      })
  );

  if (!before?.sandbox?.sandboxId) {
    throw new ApiError(
      409,
      "Run or sandbox is no longer active"
    );
  }


  // phase B - perform external operations outside the transaction.

  const sandboxId = before.sandbox.sandboxId;

  const sandbox = await connectToSandbox(sandboxId);

  const commit = await commitSandboxWorkspace(
    sandbox,
    before.branchName
  );

  let storageKey = before.storageKey;


  // skip bundle creation and upload for unchanged code.

  if (commit !== before.currentCommit || !storageKey) {

    const dir = await mkdtemp(
      join(tmpdir(), "cloud-agent-checkpoint-")
    );

    const bundlePath = join(dir, "checkpoint.bundle");

    try {
      await exportSandboxWorkspace(
        sandbox,
        bundlePath,
        commit
      );

      storageKey = await uploadBundle(
        bundlePath,
        `projects/${before.projectId}/conversations/${conversationId}/${commit}-${randomUUID()}.bundle`
      );

    } finally {
      await rm(dir, {
        recursive: true,
        force: true,
      }).catch(console.error);
    }
  }


  // phase c - revalidate before publishing the checkpoint.

  const saved = storageKey !== before.storageKey;

  await withConversationLock(conversationId, async (tx) => {
      const where = {
        ...activeWorkspace(sandboxId),
        branchName: before.branchName,
        currentCommit: before.currentCommit,
        storageKey: before.storageKey,
      };


      // read-only execution still requires validation.

      if (!saved) {
        const current = await tx.conversation.findFirst({
          where,

          select: {
            id: true,
          },
        });

        if (!current) {
          throw new ApiError(
            409,
            "Checkpoint is no longer valid"
          );
        }

        return;
      }


      // publish only if the workspace is still valid.

      const { count } = await tx.conversation.updateMany({
        where,

        data: {
          currentCommit: commit,
          storageKey,
        },
      });

      if (count !== 1) {
        throw new ApiError(
          409,
          "Checkpoint is no longer valid"
        );
      }
    }
  );


  return {
    saved,
    currentCommit: commit,
    storageKey,
  };
}