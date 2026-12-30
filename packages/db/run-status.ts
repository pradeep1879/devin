import { prisma } from "./client";

const failures = new Map<string, string>([
  ["OR_DAILY", "OpenRouter daily limit reached. Try again after the daily reset."],
  ["OR_429", "OpenRouter rate limit reached. Please try again later."],
  ["OR_402", "OpenRouter credit or spending limit reached."],
  ["OR_401", "Invalid OpenRouter API key."],
  ["OR_403", "OpenRouter denied this request."],
  ["OR_404", "No available endpoint for this model."],
  ["OR_400", "OpenRouter rejected the request. Check the model input."],
  ["OR_408", "OpenRouter request timed out."],
  ["OR_DOWN", "OpenRouter or its model provider is temporarily unavailable."],
  ["OR_LENGTH", "The model reached its output token limit."],
  ["OR_EMPTY", "OpenRouter returned an empty response."],
  ["OR_INTERRUPTED", "OpenRouter response was interrupted."],
  ["OR_ERROR", "OpenRouter request failed. Please try again."],
]);

export async function findUserRunStatus(
  userId: string,
  conversationId: string,
  runId: string
) {
  if (!userId || !conversationId || !runId) {
    return null;
  }

  const run = await prisma.agentRun.findFirst({
    where: {
      id: runId,

      conversationId,

      conversation: {
        project: {
          userId,
        },
      },
    },

    select: {
      id: true,
      status: true,
      error: true
    },
  });

  if (!run) {
    return null;
  }

  return {
    runId: run.id,
    status: run.status,
    failure: run.status === "FAILED"
      ? failures.get(run.error ?? "")
      : undefined,
  };
}