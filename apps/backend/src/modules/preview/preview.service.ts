import { prisma, withConversationLock } from "@repo/db";
import { connectToSandbox, WORKSPACE_PATH } from "../sandbox/sandbox.client";
import { preparePreviewSandbox } from "./preview.sandbox";
import { startPreviewServer } from "./preview.server";
import { ApiError } from "../../shared/errors/application-error";
import Sandbox, { SandboxNotFoundError } from "e2b";

const PREVIEW_TIMEOUT_MS = 30 * 60_000;

export async function getPreviewUrl(
  userId: string,
  conversationId: string
) {
  const { sandboxId } = await preparePreviewSandbox(userId, conversationId);

  const sandbox = await connectToSandbox(sandboxId);

  const entries = await sandbox.files.list(
      WORKSPACE_PATH,
      { depth: 1 }
    );
console.log("enteries from sandbox", entries)
  const info = await sandbox.getInfo();


  console.log("Sandbox network configuration", {
    sandboxId: sandbox.sandboxId,
    allowPublicTraffic: info.network?.allowPublicTraffic,
    hasTrafficAccessToken: Boolean(sandbox.trafficAccessToken),
  });


  const previewUrl = await startPreviewServer(sandbox);
  console.log("Preview URL", previewUrl);
  return { previewUrl };
}

export async function touchPreviewSandbox(
  userId: string,
  conversationId: string
) {
  if (!userId) {
    throw new ApiError(401, "Authentication required");
  }

  if (!conversationId) {
    throw new ApiError(400, "Conversation ID is required");
  }

  try {
    const sandboxId = await withConversationLock(
      conversationId,
      async (tx) => {
        const conversation = await tx.conversation.findFirst({
          where: {
            id: conversationId,
            project: { userId },
          },
          select: {
            activeRunId: true,
            sandbox: {
              select: {
                sandboxId: true,
                status: true,
              },
            },
          },
        });

        if (!conversation) {
          throw new ApiError(404, "Conversation not found");
        }

        const { sandbox, activeRunId } = conversation;

        if (sandbox?.status !== "RUNNING" || !sandbox.sandboxId) {
          throw new ApiError(410, "Preview is no longer running");
        }

        // the agent already keeps this sandbox alive
        if (activeRunId) return null;

        const { count } = await tx.sandboxSession.updateMany({
          where: {
            conversationId,
            sandboxId: sandbox.sandboxId,
            status: "RUNNING",
          },
          data: {
            lastActivityAt: new Date(),
          },
        });

        if (count === 0) {
          throw new ApiError(409, "Preview sandbox changed");
        }

        return sandbox.sandboxId;
      }
    );

    if (!sandboxId) return;

    // release the lock before calling e2b
    await Sandbox.setTimeout(
      sandboxId,
      PREVIEW_TIMEOUT_MS
    );

  } catch (error) {
    if (error instanceof SandboxNotFoundError) {
      throw new ApiError(410, "Preview sandbox no longer exists");
    }

    if (
      error instanceof Error &&
      error.message === "Conversation not found"
    ) {
      throw new ApiError(404, "Conversation not found");
    }

    throw error;
  }
}