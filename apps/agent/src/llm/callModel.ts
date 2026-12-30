import type { ContextMessage } from "../context/context.type";
import { appendToolCall, type PendingToolCall } from "./appendToolCall";
import { openRouter } from "./client";
import { convertToOpenRouterMessages } from "./message";
import { modelError, OpenRouterFailure } from "./openRouterFailure";
import { getTools } from "./tools";

type CallModelInput = {
  model: string;
  messages: ContextMessage[];
  allowSubagents: boolean;
  signal: AbortSignal;
  onText?: (fragment: string) => void | Promise<void>;
}


export const callModel = async ({
  model,
  messages,
  allowSubagents,
  signal,
  onText
}: CallModelInput) => {
  signal.throwIfAborted();
  
  const stream = await openRouter.chat.send(
    {
      chatRequest:{
        model,
        messages: convertToOpenRouterMessages(messages),
        tools: getTools(allowSubagents),
        stream: true,
      },
    },
    { signal }
  ).catch((error: unknown) => {
    throw modelError(error, signal)
  });

  let text = "";
  let totalTokens: number | null = null;
  let finishReason: string | null = null;
  const toolCalls = new Map<number, PendingToolCall>();

  for await (const chunk of stream){
    signal.throwIfAborted();
     if (chunk.error) {
      throw modelError(chunk.error, signal);
    }
    if (chunk.usage) {
      totalTokens = chunk.usage.totalTokens;
    }

    const choice = chunk.choices[0];
    if(!choice){
      continue;
    }
    if(choice.finishReason){
      finishReason = choice.finishReason;
    }

    const { content, toolCalls: fragments } = choice.delta;

    if(content){
      text += content;
      await onText?.(content)
    }

    for(const fragment of fragments ?? [] ){
      appendToolCall(toolCalls, fragment)
    }
  }

  signal.throwIfAborted();


  const expectedReason = toolCalls.size > 0 ? "tool_calls" : "stop";

  if (finishReason !== expectedReason) {
    throw new OpenRouterFailure(finishReason === "length" ? "OR_LENGTH" : "OR_INTERRUPTED");
  }

  if (!toolCalls.size && !text.trim()){ 
    throw new OpenRouterFailure("OR_EMPTY");
  }


  const calls: PendingToolCall[] = [];
  const seenIds = new Set<string>();

  for (let index = 0; index < toolCalls.size; index++) {
    const call = toolCalls.get(index);

    if (!call?.id || !call.name){
       throw new Error("INCOMPLETE_TOOL_CALL");
    }

    if (seenIds.has(call.id)){ 
      throw new Error("DUPLICATE_TOOL_CALL");
    }

    seenIds.add(call.id);
    calls.push(call);
  }

  return { text, toolCalls: calls, totalTokens };
}