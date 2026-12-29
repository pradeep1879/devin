import { prisma, withConversationLock, findUserRunStatus } from "@repo/db"
import { recoverExpiredPreparation } from "../sandbox/preparation/recoverExpiredPreparation";
import { ApiError } from "../../shared/errors/application-error"

function handleConversationError(error: unknown): never {
  if(error instanceof Error &&error.message === "Conversation not found"){
    throw new ApiError(404, "Conversation not found");
  }

  throw error;
}


export const sendMessage = async (
  userId: string,
  conversationId: string,
  content: string
) => {
  if(!userId){
    throw new ApiError(401, "Authentication required")
  }

  if(!conversationId){
    throw new ApiError(404, "Message not found")
  }

  if(!content.trim()){
    throw new ApiError(400, "Message can't be empty.")
  }

  return withConversationLock(conversationId, async (tx) => {
    const conversation = await tx.conversation.findUnique({
      where:{
        id: conversationId,
        project: {
          userId
        },
      },
      select: {
        sandbox: {
          select: {
            status: true,
            preparationId: true,
          }
        },
        activeRun: {
          select: {
            id: true,
            conversationId: true,
            status: true,
            cancelRequestedAt: true
          }
        }
      }
    });

    if(!conversation){
      throw new ApiError(404, "Conversation not found.")
    }

    const { activeRun, sandbox } = conversation;

    if (!activeRun && sandbox?.status === "CREATING") {
       await recoverExpiredPreparation(tx, conversationId, sandbox.preparationId);
    }
    
    if(activeRun &&  ( activeRun.conversationId !== conversationId || activeRun.cancelRequestedAt !== null || 
        (activeRun.status !== "QUEUED" && activeRun.status !== "RUNNING"))) {
      throw new ApiError(409, "The current run can't accept the messages")
    }

    const run = activeRun ?? ( await tx.agentRun.create({
      data:{ conversationId },
      select: {
        id: true
      }
    }));

    const message = await tx.chatMessage.create({
      data:{
        conversationId,
        runId: run.id,
        role: "USER",
        content
      }
    });

    await tx.conversation.update({
      where:{ id: conversationId },
      data:{
        activeRunId: run.id,
        updatedAt: new Date()
      }
    });
    return {
      message,
      runId: run.id,
      isNewRun: activeRun === null,
    };

  }).catch(handleConversationError)
}

export const getConversationMessages = async (
  userId: string,
  conversationId: string
) => {
  if (!userId) {
    throw new ApiError(401, "Authentication required");
  }

  if (!conversationId) {
    throw new ApiError(400, "Conversation ID required");
  }

  const conversation = await prisma.conversation.findFirst({
    where:{
      id: conversationId,
      project:{
        userId
      }
    },
    select:{
      messages:{
        orderBy: [
          { createdAt: "asc" },
          { id: "asc" }
        ],
        select:{
          id: true,
          runId: true,
          role: true,
          content: true,
          createdAt: true,
        }
      }
    }
  });

  if (!conversation) {
    throw new ApiError(404, "Conversation not found");
  }

  return conversation.messages;
}


export const cancelAgentRun = async (
  userId: string,
  conversationId: string,
  runId: string
) => {
  if (!userId) {
    throw new ApiError(401, "Authentication required");
  }

  if (!conversationId || !runId) {
    throw new ApiError(
      400,
      "Conversation ID and run ID required"
    );
  }

  return await withConversationLock(conversationId, async (tx) => {
    const fields = {
      id: true,
      status: true,
      cancelRequestedAt: true
    } as const;

    const result = await tx.agentRun.findFirst({
      where:{
        id: runId,
        conversationId,
        conversation:{
          project:{
            userId
          }
        }
      },
      select:{
        ...fields,
        conversation: {
          select:{
            activeRunId: true,
          }
        }
      }
    });

    if (!result) {
      throw new ApiError(404, "Agent run not found");
    }

    const { conversation, ...run } = result;

    if(run.status !== "QUEUED" && run.status !== "RUNNING"){
      return run;
    }

    if (conversation.activeRunId !== runId) {
      throw new ApiError(409, "This run is no longer active");
    }

    const now = new Date();

    if(run.status === 'QUEUED'){
      const cancelled = await tx.agentRun.update({
        where: {
          id: runId
        },
        data:{
          status: "CANCELLED",
          cancelRequestedAt: now,
          finishedAt: now
        },
        select: { ...fields }
      });


      await tx.conversation.update({
        where:{
          id: conversationId,
          activeRunId: runId
        },
        data:{
          activeRunId: null
        }
      });

      return cancelled
    }


    if (run.cancelRequestedAt) {
      return run;
    }

    return tx.agentRun.update({
      where: {
        id: runId,
        status: "RUNNING",
      },
      data: {
        cancelRequestedAt: now,
      },
      select: fields,
    })

  }).catch(handleConversationError)
}


export const getRunStatus = async (
  userId: string,
  conversationId: string,
  runId: string
) => {
  if (!userId) {
    throw new ApiError(
      401,
      "Authentication required"
    );
  }

  if (!conversationId || !runId) {
    throw new ApiError(
      400,
      "Conversation ID and run ID required"
    );
  }

  const run = await findUserRunStatus(
    userId,
    conversationId,
    runId
  );

  if (!run) {
    throw new ApiError(
      404,
      "Agent run not found"
    );
  }

  return run;
};