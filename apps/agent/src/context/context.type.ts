import type { AgentMessageInput } from "../agent-loop/message.types";


export type BuildAgentContextInput = {
  conversationId: string;
  runId: string;
  agentInstanceId: string;
  workingDirectory: string;
  signal: AbortSignal;
};

export type ContextMessage =
  | AgentMessageInput
  | {
      role: "TASK";
      content: {
        text: string;
      };
    }
  | {
      role: "SUMMARY";
      content: {
        text: string;
      };
    };

export type AgentContext = {
  messages: ContextMessage[];
  afterSequence: number;
};