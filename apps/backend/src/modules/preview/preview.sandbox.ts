import { withConversationLock } from "@repo/db"
import { prepareReservedSandbox, type PreparedSandbox } from "../sandbox/preparation/prepareReservedSandbox"
import { failSandboxPreparation  } from "../sandbox/preparation/failSandboxPreparation"
import { ApiError } from "../../shared/errors/application-error"
import { recoverExpiredPreparation } from "../sandbox/preparation/recoverExpiredPreparation";
import { randomUUID } from "node:crypto"


type PreviewReservation = Extract<
  Awaited<ReturnType<typeof reservePreviewSandbox>>,
  { type: "RESERVED" }
>;


export const reservePreviewSandbox = async(
  userId:string,
  conversationId: string
) => {
  try {
    return await withConversationLock(conversationId, async(tx) =>{
    const conversation = await tx.conversation.findFirst({
      where:{
        id: conversationId,
        project:{ userId }
      },
      select:{
        activeRunId: true,
        branchName: true,
        currentCommit: true,
        storageKey: true,
        sandbox:{
          select:{
            sandboxId:true,
            status: true,
            preparationId: true,
          }
        }
      }
    })

    if(!conversation){
      throw new ApiError(404, "Coversation not found.")
    }

    const { activeRunId, branchName, currentCommit, storageKey, sandbox, } = conversation;
     // leave the agent's workspace alone while it's working
    if(activeRunId){
      if(sandbox?.status !== "RUNNING" || !sandbox.sandboxId){
        throw new ApiError(409, "Agent worksapce is not ready")
      }

      return {
        type: "EXISTING",
        sandboxId: sandbox?.sandboxId
      } as const;
    }

    

    if(sandbox?.status === "CREATING"){
      await recoverExpiredPreparation(tx, conversationId, sandbox.preparationId);
    }

    if(!currentCommit || !storageKey){
      throw new ApiError(409, "Conversation checkpoint is missing")
    }

    const reusableSandboxId = sandbox?.status === "RUNNING" || sandbox?.status === "PAUSED" ? sandbox.sandboxId : null;

    const preparationId = randomUUID();

    const data = {
      status: "CREATING",
      preparationId,
      sandboxId: reusableSandboxId
    } as const;

    await tx.sandboxSession.upsert({
      where:{conversationId},
      create:{
        conversationId,
        ...data
      },
      update: data
    });

    return {
      type: "RESERVED",
      preparationId,
      reusableSandboxId,
      branchName,
      currentCommit,
      storageKey
    } as const;
  })
  } catch (error) {
    if(error instanceof Error && error.message === "Conversation not found"){
      throw new ApiError(404, "Conversation not found");
    }

    throw error;
  }
}

export const completePreviewSandbox = async (
  conversationId: string,
  reservation: PreviewReservation,
  prepared: PreparedSandbox
) => {
  await withConversationLock(conversationId, async (tx) => {
    const { count } = await tx.sandboxSession.updateMany({
      where: {
        conversationId,
        status: "CREATING",
        preparationId: reservation.preparationId,
        sandboxId: reservation.reusableSandboxId,

        // the agent or the saved workspace may have changed while we waited
        conversation: {
          activeRunId: null,
          branchName: reservation.branchName,
          currentCommit: reservation.currentCommit,
          storageKey: reservation.storageKey,
        },
      },
      data: {
        sandboxId: prepared.sandboxId,
        status: "RUNNING",
        preparationId: null,
        lastActivityAt: new Date(),
      },
    });

    if (count !== 1) {
      throw new ApiError(409, "Preview reservation is no longer valid");
    }
  });
}

export const  preparePreviewSandbox = async(
  userId: string,
  conversationId: string
) => {
  const reservation = await reservePreviewSandbox(userId, conversationId);

  // the agent already has a running workspace
  if (reservation.type === "EXISTING") {
    return reservation;
  }
  let prepared: PreparedSandbox | undefined
  try {
    prepared = await prepareReservedSandbox(reservation);

    await completePreviewSandbox(conversationId, reservation, prepared)

    return { sandboxId: prepared.sandboxId }

  } catch (error) {
    await failSandboxPreparation( conversationId, reservation.preparationId, prepared ).catch((cleanupError) => {
      console.error("Preview cleanup failed", cleanupError);
    });
    throw error
  }
}

