export type UserMessageContent = {
  chatMessageId: string;
  text: string;
}

export type SystemMessageContent = {
  text: string
}


export type BashToolCall = {
  callId: string;
  name: "bash";
  arguments: {
    command: string;
  }
}

export type SubagentToolCall = {
  callId: string;
  name: "subagent";
  arguments: {
    task: string;
  }
}

export type ToolCall = BashToolCall | SubagentToolCall

export type ToolMessageContent =
  | {
      callId: string;
      name: "bash";

      result: {
        stdout: string;
        stderr: string;
        exitCode: number;
      };

      error?: never;
    }

  | {
      callId: string;
      name: "subagent";

      result: {
        childAgentId: string;
        text: string;
      };

      error?: never;
    }

  | {
      callId: string;
      name: ToolCall["name"];

      error: {
        code: string;
        message: string;
      };

      result?: never;
    };


export type AssistantMessageContent =
  | {
      text: string;
      chatMessageId?: string;
      toolCalls?: never;
    }
  | {
      toolCalls: [ToolCall, ...ToolCall[]];
      text?: string;
      chatMessageId?: never;
    };

    
export type AgentMessageInput =
  | {
      role: "USER";
      content: UserMessageContent;
    }
  | {
      role: "SYSTEM";
      content: SystemMessageContent;
    }
  | {
      role: "ASSISTANT";
      content: AssistantMessageContent;
    }
  | {
      role: "TOOL";
      content: ToolMessageContent;
    };