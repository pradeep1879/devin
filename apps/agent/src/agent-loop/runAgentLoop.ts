import { buildAgentContext } from "../context/buildAgentContext";
import { callModel } from "../llm/callModel";
import { parseToolCall } from "../llm/parseToolCall";
import { createRunPreview } from '../streaming/runPreview'

import type { RunAgentLoop } from "./agent-loop.type";
import { saveAgentMessage } from "./saveAgentMessage";
import { executeBash } from "../tools/bash/executeBash";
import { executeSubagents } from "../tools/subagent/executeSubagents";
import { MAX_DEPTH } from "../tools/subagent/subagent.service";
import type { ToolMessageContent } from "./message.types";
import { compactAgentContext } from "../context/compaction";

const MAX_ITERATIONS = 30;
const ALLOW_SUBAGENTS = true;

export const runAgentLoop: RunAgentLoop = async (input) => {

  const { runId, conversationId, agentInstanceId, 
      sandbox, depth, workingDirectory, signal } = input;

  const run = { runId, conversationId };

  signal.throwIfAborted();

    const isMainAgent = depth === 0;
    const allowSubagents = depth < MAX_DEPTH;

    const model = process.env.OPENROUTER_MODEL?.trim();
    if (!model) throw new Error("OPENROUTER_MODEL is missing");


  for (let iteration = 1; iteration <= MAX_ITERATIONS; iteration++) {
    signal.throwIfAborted();

    const { messages, afterSequence } = await buildAgentContext(input);

    const preview = isMainAgent ? createRunPreview(runId) : undefined;

    const { text, toolCalls, totalTokens } = await callModel({
      model,
      messages,
      allowSubagents,
      onText: preview?.onText,
      signal,
    });

    signal.throwIfAborted();

    // Validate the entire batch before saving or executing any call.
    const calls = toolCalls.map((rawCall) => {
      const parsed = parseToolCall(rawCall, ALLOW_SUBAGENTS);

      if (!parsed.success) throw new Error(parsed.error);
      
      return parsed.data;
    });

    const [first, ...rest] = calls;
    if (!first) {
      preview?.saving()
      // completeAgentRunIfIdle() saves the final reply after the checkpoint.
      return { agentInstanceId, afterSequence, text };
    }

    await saveAgentMessage(run, agentInstanceId, {
      role: "ASSISTANT",
      content: { text, toolCalls: [first, ...rest] },
    }, signal);

    let index: number = 0;
    while(index < calls.length){
      signal.throwIfAborted();
      
      const call = calls[index];
      if (!call) {
        throw new Error("INVALID_TOOL_CALL");
      }
      index++;
      preview?.tool(call.name);

      let results: ToolMessageContent[];
      if(call?.name === "bash"){
        const result = await executeBash(call, sandbox, workingDirectory, signal)
        results = [result];
      }else{
        const batch = [call];
        while(index < calls.length){
          const next = calls[index]!;
          
          if(next?.name !== "subagent"){
            break;
          }
          batch.push(next);
          index++;
        }
        results = await executeSubagents({parent: input, calls: batch, runAgentLoop})
      }

      for(const content of results){
        await saveAgentMessage(run, agentInstanceId, { role: "TOOL", content}, signal)
      }
    }

    await compactAgentContext({ ...input, model }, totalTokens);

  }

  throw new Error("MAX_ITERATIONS_EXCEEDED");
};
