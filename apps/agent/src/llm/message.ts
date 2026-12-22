import type { ChatMessages } from "@openrouter/sdk/models";
import type { ContextMessage } from "../context/context.type";

export const convertToOpenRouterMessages = (
  messages: ContextMessage[],
): ChatMessages[] => {
  const convertedMessages: ChatMessages[] = [];

  for (const message of messages) {
    const converted = convertMessage(message);

    convertedMessages.push(converted);
  }

  return convertedMessages;
}


export const convertMessage = (message: ContextMessage): ChatMessages => {
  switch (message.role){
    case "SYSTEM": 
    return { role: "system", content: message.content.text };

    case "USER":
      return { role: "user", content: message.content.text };

    case "TASK":
      return { role: "user", content: `Assigned task:\n${message.content.text}` };

    case "SUMMARY": 
      return { role: "user", content: `Earlier work (background only):\n${message.content.text}` };

    case "ASSISTANT":{
      const { text, toolCalls } = message.content;
      if (!toolCalls) return { role: "assistant", content: text };

      return {
        role: "assistant",
        content: text ?? null,
        toolCalls: toolCalls.map((call) => ({
          id: call.callId,
          type: "function",
          function: {
            name: call.name,
            arguments: JSON.stringify(call.arguments)
          }
        }))
      }
    }

    case "TOOL":{ 
      const { callId, result, error} = message.content;
      return {
        role: "tool",
        toolCallId: callId,
        content: JSON.stringify(error ? { error } : result)
      }
    }
  }
}