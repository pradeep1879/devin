import { NotFoundError } from "e2b";
import { prisma } from "../../infra/database/client"
import { connectToSandbox, createSandbox, exportSandboxWorkspace, extendSandboxTimeout, killSandbox, pauseSandbox, restoreSandboxWorkspace, WORKSPACE_PATH } from "./sandbox.client";
import { withConversationLock } from "@repo/db";
import { ApiError } from "../../shared/errors/application-error";
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from "node:os";
import { uploadBundle } from "../project/project.storage";



const SANDBOX_IDLE_TIMEOUT_MS = 10 * 60 * 1000;

export async function prepareSandbox(
  conversationId: string,
  runId: string
) {
  let createdSandboxId: string | undefined;

  try {
    return await withConversationLock(
      conversationId,
      async (tx) => {
        const conversation = await tx.conversation.findUnique({
            where: {
              id: conversationId,
            },
            include: {
              sandbox: true,
            },
          });
          
        if (!conversation) {
          throw new ApiError(404,"Conversation not found");
        }

        if(conversation.activeRunId !== runId) {
          throw new ApiError(409, "Run is no longer active");
        }
        if(!conversation.currentCommit ||!conversation.storageKey){
          throw new ApiError(400,"Conversation workspace is not initialized");
        }

        const existing = conversation.sandbox;

        // Reuse or resume existing sandbox.
        if (existing?.sandboxId &&(existing.status === "RUNNING" ||existing.status === "PAUSED")){
          try {
            const sandbox = await connectToSandbox(
              existing.sandboxId
            );

            await extendSandboxTimeout(sandbox);

            await tx.sandboxSession.update({
              where: { conversationId },
              data: {
                status: "RUNNING",
                lastActivityAt: new Date(),
              },
            });

            return {
              sandboxId: sandbox.sandboxId,
              workingDirectory: WORKSPACE_PATH,
            };
          } catch (error) {
            if (!(error instanceof NotFoundError)) {
              throw error;
            }
          }
        }

        // create a replacement sandbox.
        const sandbox = await createSandbox();

        createdSandboxId = sandbox.sandboxId;

        await restoreSandboxWorkspace(
          sandbox,
          conversation.storageKey,
          conversation.branchName,
          conversation.currentCommit
        );

        await tx.sandboxSession.upsert({
          where: { conversationId },
          create: {
            conversationId,
            sandboxId: sandbox.sandboxId,
            status: "RUNNING",
            lastActivityAt: new Date(),
          },
          update: {
            sandboxId: sandbox.sandboxId,
            status: "RUNNING",
            lastActivityAt: new Date(),
          },
        });

        return {
          sandboxId: sandbox.sandboxId,
          workingDirectory: WORKSPACE_PATH,
        };
      }
    );
  } catch (error) {
    if(createdSandboxId) {
      await killSandbox(createdSandboxId)
        .catch(console.error);
    }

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
      throw new Error("Cannot terminate an active sandbox");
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

    if (
      !session?.sandboxId ||
      session.status !== "RUNNING"
    ) {
      throw new Error("Running sandbox not found");
    }

    if (session.conversation.activeRunId !== runId) {
      throw new Error("Run is no longer active");
    }

    const sandbox = await connectToSandbox(session.sandboxId);

    await extendSandboxTimeout(sandbox);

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


export const saveSandboxWorkspace = async (
  conversationId: string,
  runId: string
) => {
  return await withConversationLock(conversationId, async (tx) => {
    const conversation = await tx.conversation.findUnique({
      where:{ id: conversationId },
      include:{
        sandbox: true
      }
    });

    if(!conversation){
      throw new ApiError(404, "Conversation not found")
    }

    if(conversation.activeRunId !== "runId"){
      throw new ApiError(400, "Agent Run is no longer active");
    }

    const session = conversation.sandbox;
    if(!session?.sandboxId || session.status !== "RUNNING"){
      throw new ApiError(404, "Running sandbox is not found.")
    }

    const sandbox = await connectToSandbox(session.sandboxId);

    const tempDirectory = await mkdtemp(
      join(tmpdir(), "cloud-agent-checkpoint-")
    );

    const bundlePath = join(
      tempDirectory,
      "checkpoint.bundle"
    );

    try {
      const commit = await exportSandboxWorkspace(
        sandbox,
        bundlePath,
        conversation.branchName
      );

      if(commit === conversation.currentCommit && conversation.storageKey){
        return {
          saved: false,
          currentCommit: commit,
          storageKey: conversation.storageKey
        }
      }

      const storageKey = await uploadBundle(
        bundlePath,
        `projects/${conversation.projectId}/conversations/${conversationId}/${commit}.bundle`
      );

      await tx.conversation.update({
        where: {
          id: conversationId,
        },
        data: {
          currentCommit: commit,
          storageKey,
        },
      });

      return {
        saved: true,
        currentCommit: commit,
        storageKey,
      };
    } finally {
      await rm(tempDirectory, {
        recursive: true,
        force: true,
      }).catch(console.error);
    }
  });
}