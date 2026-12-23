import { withConversationLock } from "@repo/db";
import { ApiError } from "../../../shared/errors/application-error";
import { randomUUID } from "node:crypto";


export const reserveSandboxPreparation = async (
  conversationId: string,
  runId: string
) => {
  return await withConversationLock(conversationId, async (tx) => {
    const conversation = await tx.conversation.findFirst({
      where:{
        id: conversationId, 
        activeRunId: runId,
        activeRun:{
          is:{
            conversationId,
            status: "RUNNING",
            startedAt: { not: null },
            finishedAt: null,
            cancelRequestedAt: null,
            leaseExpiresAt: { gt: new Date() }
          }
        }
      },
      select:{
        branchName: true,
        currentCommit: true,
        storageKey: true,
        sandbox:{
          select:{
            status: true,
            sandboxId: true,
          }
        }
      }
    });

    if(!conversation){
      throw new ApiError(409, "Run is no longer exits.")
    }

    const { sandbox, branchName, currentCommit, storageKey } = conversation;

    // validate the current workspace
    if (!currentCommit || !storageKey) {
      throw new ApiError(400, "Conversation workspace is not initialized");
    }

    // prevent duplicate preparation
    if(sandbox?.status === "CREATING"){
      throw new ApiError(409, "Sandbox preparation already in progress.")
    }

    const reusableSandboxId = 
      sandbox?.status === "RUNNING" || sandbox?.status === "PAUSED" ? sandbox.sandboxId : null;


      const preparationId = randomUUID();

      // reserver sandbox preparation

      await tx.sandboxSession.upsert({
        where:{
          conversationId
        },
        create:{
          conversationId,
          preparationId,
          status: "CREATING"
        },
        update: {
          preparationId,
          status: "CREATING",
          sandboxId: reusableSandboxId
        }
      })

      return {
        preparationId, 
        reusableSandboxId,
        currentCommit,
        branchName,
        storageKey
      }
  })
}


