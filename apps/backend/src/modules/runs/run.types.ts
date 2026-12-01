export type SubmitMessageInput = {
  clientMessageId: string;
  text: string;
};

export type RunBudgets = {
  maxDurationMs: number;
  maxTokens: bigint;
  maxCost: string;
  maxAgentCount: number;
  maxDepth: number;
};

export type RunConfiguration = {
  mainAgentDefinitionId?: string;
  budgets: RunBudgets;
};
