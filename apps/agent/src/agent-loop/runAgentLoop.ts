import { Sandbox } from "e2b";
import { buildAgentContext } from "../context/buildAgentContext";
import { callModel } from "../llm/callModel";
import { parseToolCall } from "../llm/parseToolCall";
import { createRunPreview } from '../streaming/runPreview'

import type { RunAgentLoop } from "./agent-loop.type";
import { saveAgentMessage } from "./saveAgentMessage";
import { executeTool } from "../tools/bash/executeBash";

import { compactAgentContext } from "../context/compaction";

const MAX_ITERATIONS = 30;
const ALLOW_SUBAGENTS = false;

export const runAgentLoop: RunAgentLoop = async (input) => {

  const { runId, conversationId, agentInstanceId, 
      sandboxId, workingDirectory, signal } = input;

  const run = { runId, conversationId };

  signal.throwIfAborted();

  const model = process.env.OPENROUTER_MODEL?.trim();
  if (!model) throw new Error("OPENROUTER_MODEL is missing");


  const sandbox = await Sandbox.connect(sandboxId);

  for (let iteration = 1; iteration <= MAX_ITERATIONS; iteration++) {
    signal.throwIfAborted();

    const { messages, afterSequence } = await buildAgentContext(input);

    const preview = createRunPreview(runId)

    const { text, toolCalls, totalTokens } = await callModel({
      model,
      messages,
      allowSubagents: ALLOW_SUBAGENTS,
      onText: preview.onText,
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
      preview.saving()
      // completeAgentRunIfIdle() saves the final reply after the checkpoint.
      return { agentInstanceId, afterSequence, text };
    }

    await saveAgentMessage(run, agentInstanceId, {
      role: "ASSISTANT",
      content: { text, toolCalls: [first, ...rest] },
    }, signal);

    for (const call of calls) {
      signal.throwIfAborted();

      preview.tool(call.name)

      const content = await executeTool({ call, sandbox, workingDirectory, signal });

      await saveAgentMessage(run, agentInstanceId, { role: "TOOL", content }, signal);
    }

    await compactAgentContext({ ...input, model }, totalTokens);

  }

  throw new Error("MAX_ITERATIONS_EXCEEDED");
};
