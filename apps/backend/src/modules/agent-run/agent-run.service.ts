import { prisma } from "../../infra/database/client.ts";
import { ApiError } from "../../shared/errors/application-error.ts";
import { createRunForMessage } from "../runs/run.service.ts";
import type { CreateAgentRunInput } from "./agent-run.validation.ts";

export async function createAgentRun(
  userId: string,
  projectId: string,
  input: CreateAgentRunInput,
) {
  const conversation = await prisma.conversation.findFirst({
    where: {
      id: input.conversationId,
      projectId,
      project: { userId },
    },
    select: { id: true },
  });

  if (!conversation) {
    throw new ApiError(404, "Conversation not found in this project");
  }

  return createRunForMessage(userId, conversation.id, {
    text: input.task,
    clientMessageId: input.clientMessageId,
  });
}


