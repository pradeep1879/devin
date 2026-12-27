import type { AgentRunJobData } from "@repo/redis";
import type Sandbox from "e2b";

export type AgentLoopInput = AgentRunJobData & {
  agentInstanceId: string;
  sandbox: Sandbox;
  depth: number;
  workingDirectory: string;
  signal: AbortSignal;
}


export type RunAgentLoop = (input: AgentLoopInput) => Promise<{
  agentInstanceId: string;
  afterSequence: number;
  text: string;
}>;