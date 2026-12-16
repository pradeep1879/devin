import { prisma } from "@repo/db";
import { randomUUID } from "node:crypto";
import { getProjectById } from "../project/project.service";


export class ConversationNotFoundError extends Error {}

export async function createConversation(
  userId: string,
  projectId: string,
  title: string = "New conversation"
) {
  const project = await getProjectById(
    userId,
    projectId
  );

  if (!project.currentCommit || !project.storageKey) {
    throw new Error("Project is not initialized");
  }

  const conversationId = randomUUID();

  return await prisma.conversation.create({
    data: {
      id: conversationId,
      projectId: project.id,
      title,
      branchName: `conversation/${conversationId}`,
      baseCommit: project.currentCommit,
      currentCommit: project.currentCommit,
      storageKey: project.storageKey,
    },
  });
}

export async function getProjectConversations(
  userId: string,
  projectId: string
) {
  await getProjectById(userId, projectId);

  return await prisma.conversation.findMany({
    where: {
      projectId,
    },
    orderBy: {
      updatedAt: "desc",
    },
  });
}

export async function getConversationById(
  userId: string,
  conversationId: string
) {
  const conversation = await prisma.conversation.findUnique({
    where: {
      id: conversationId,
      project: {
        userId,
      },
    },
  });

  if (!conversation) {
    throw new ConversationNotFoundError(
      "Conversation not found"
    );
  }

  return conversation;
}


export async function updateConversation(
  userId: string,
  conversationId: string,
  title: string
) {
  await getConversationById(userId, conversationId);

  return await prisma.conversation.update({
    where: {
      id: conversationId,
      project: {
        userId,
      },
    },
    data: {
      title,
    },
  });
}