import type { AgentRunJobData } from "@repo/redis";

export type RunAgentLoop = (input: {
  runId: string;
  conversationId: string;
  agentInstanceId: string;
  sandboxId: string;
  workingDirectory: string;
  signal: AbortSignal;
}) => Promise<{
  agentInstanceId: string;
  afterSequence: number;
  text: string;
}>;