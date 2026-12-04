import { randomUUID } from "node:crypto";
import { prisma } from "../../infra/database/client.ts";
import { ApiError } from "../../shared/errors/application-error.ts";
import { messageSelect } from "../runs/run.service.ts";
import { initializeConversationBranch } from "../../infra/git/project-git.repository.ts";

export { createRunForMessage as submitConversationMessage } from "../runs/run.service.ts";

export type CreateConversationInput = {
  title: string;
};

export type ListConversationsInput = {
  limit: number;
  cursor?: string;
};

type ConversationDatabase = Pick<typeof prisma, "project" | "conversation">;

// return public metadata explicitly: nextEventSequence is an internal BigInt.
const conversationSelect = {
  id: true,
  projectId: true,
  title: true,
  status: true,
  activeRunId: true,
  createdAt: true,
  updatedAt: true,
} as const;

async function requireOwnedProject(
  userId: string,
  projectId: string,
  database: ConversationDatabase,
) {
  const project = await database.project.findFirst({
    where: { id: projectId, userId },
    select: { id: true },
  });

  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  return project;
}

export async function createConversation(
  userId: string,
  projectId: string,
  input: CreateConversationInput,
  database: ConversationDatabase = prisma,
) {
  const project = await database.project.findFirst({
    where: { id: projectId, userId },
    select: { id: true, source: true, currentCommit: true },
  });

  if (!project) {
    throw new ApiError(404, "Project not found");
  }

  // keep the existing path for projects without a github repo.
  if (project.source !== "GITHUB") {
    return database.conversation.create({
      data: { projectId: project.id, title: input.title },
      select: conversationSelect,
    });
  }

  const baseCommitSha = project.currentCommit;

  if (!baseCommitSha) {
    throw new ApiError(409, "Import the project repository before starting a conversation");
  }

  // use the same id for the git branch and the conversation row.
  const conversationId = randomUUID();

  await initializeConversationBranch({
    projectId: project.id,
    conversationId,
    baseCommitSha,
  });

  // save the chat and its pinned workspace together once the branch exists.
  return database.conversation.create({
    data: {
      id: conversationId,
      projectId: project.id,
      title: input.title,
      workspaces: {
        create: {
          kind: "PRIMARY",
          status: "READY",
          baseCommitSha,
        },
      },
    },
    select: conversationSelect,
  });
}

export async function listConversations(
  userId: string,
  projectId: string,
  input: ListConversationsInput,
  database: ConversationDatabase = prisma,
) {
  await requireOwnedProject(userId, projectId, database);

  if (input.cursor) {
    const cursorConversation = await database.conversation.findFirst({
      where: { id: input.cursor, projectId },
      select: { id: true },
    });

    if (!cursorConversation) {
      throw new ApiError(400, "Invalid conversation cursor");
    }
  }

  const conversations = await database.conversation.findMany({
    where: { projectId, project: { userId } },
    select: conversationSelect,
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: input.limit + 1,
    ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
  });

  const hasMore = conversations.length > input.limit;
  const page = hasMore ? conversations.slice(0, input.limit) : conversations;

  return {
    conversations: page,
    pagination: {
      limit: input.limit,
      nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
    },
  };
}

export async function getConversationById(
  userId: string,
  conversationId: string,
  database: Pick<typeof prisma, "conversation"> = prisma,
) {
  const conversation = await database.conversation.findFirst({
    where: { id: conversationId, project: { userId } },
    select: {
      ...conversationSelect,
      _count: { select: { chatMessages: true, agentRuns: true } },
    },
  });
  if (!conversation) throw new ApiError(404, "Conversation not found");

  const { _count, ...metadata } = conversation;
  return { ...metadata, counts: _count };
}

export async function listConversationMessages(
  userId: string,
  conversationId: string,
  input: ListConversationsInput,
  database: Pick<typeof prisma, "conversation" | "chatMessage"> = prisma,
) {
  const conversation = await database.conversation.findFirst({
    where: { id: conversationId, project: { userId } },
    select: { id: true },
  });
  if (!conversation) throw new ApiError(404, "Conversation not found");

  if (input.cursor) {
    const cursor = await database.chatMessage.findFirst({
      where: { id: input.cursor, conversationId },
      select: { id: true },
    });
    if (!cursor) throw new ApiError(400, "Invalid message cursor");
  }

  const messages = await database.chatMessage.findMany({
    where: { conversationId, conversation: { project: { userId } } },
    select: messageSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: input.limit + 1,
    ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
  });
  const hasMore = messages.length > input.limit;
  const page = hasMore ? messages.slice(0, input.limit) : messages;

  return {
    messages: page,
    pagination: {
      limit: input.limit,
      nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
    },
  };
}
