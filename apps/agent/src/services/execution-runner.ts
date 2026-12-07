import { runAgentLoop, type AgentLoopResult } from "../agent-loop.ts";
import { buildModelInput } from "../context/context-builder.ts";
import { callAgentModel } from "../lib/openrouter.ts";
import { extractFinalAssistantText } from "../tools/helper.ts";
import { connectToSandbox } from "./sandbox.service.ts";

const MAX_REPLY_LENGTH = 20_000;

type RunExecutionInput = {
  context: Parameters<typeof runAgentLoop>[0]["context"];
  signal: AbortSignal;
  memory: Parameters<typeof runAgentLoop>[0]["memory"];
  sandbox?: {
    providerSandboxId: string;
    workingDirectory: string;
  };
};

export async function runExecution(input: RunExecutionInput): Promise<AgentLoopResult> {
  const { context, signal, memory, sandbox: target } = input;
  signal.throwIfAborted();

  let result: AgentLoopResult;

  if (target) {
    const sandbox = await connectToSandbox(target.providerSandboxId, signal);
    signal.throwIfAborted();

    result = await runAgentLoop({
      context,
      memory,
      sandbox,
      workingDirectory: target.workingDirectory,
      signal,
    });
  } else {
    if (context.mode === "resume") {
      throw new Error("Resuming an approved tool call requires a prepared sandbox");
    }

    const response = await callAgentModel(buildModelInput(context), signal);

    if (response.output.some(({ type }) => type === "function_call")) {
      throw new Error("The text-only turn returned a tool call");
    }

    result = { status: "completed", reply: extractFinalAssistantText(response.output) };
  }

  signal.throwIfAborted();

  if (result.status === "completed") {
    if (result.reply.length > MAX_REPLY_LENGTH) {
      throw new Error("The assistant reply exceeds the backend reply limit");
    }

    // both paths save the final reply here.
    await memory.appendMessages([{
      role: "ASSISTANT",
      kind: "TEXT",
      content: { role: "assistant", content: result.reply },
    }]);
  }

  return result;
}