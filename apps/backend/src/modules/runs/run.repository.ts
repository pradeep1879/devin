// Public projection excludes private prompts, worker leases, and model history.
export const runSelect = {
  id: true,
  projectId: true,
  conversationId: true,
  task: true,
  status: true,
  waitingReason: true,
  triggerMessageId: true,
  finalMessageId: true,
  cancelRequestedAt: true,
  startedAt: true,
  finishedAt: true,
  errorCode: true,
  errorMessage: true,
  maxDurationMs: true,
  maxTokens: true,
  maxCost: true,
  maxAgentCount: true,
  maxDepth: true,
  createdAt: true,
  updatedAt: true,
} as const;

export function serializeRun<
  T extends { maxTokens: bigint; maxCost: { toString(): string } },
>(run: T) {
  return {
    ...run,
    maxTokens: run.maxTokens.toString(),
    maxCost: run.maxCost.toString(),
  };
}
