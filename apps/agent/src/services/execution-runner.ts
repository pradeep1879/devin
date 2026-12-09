import { runAgentLoop, type AgentLoopResult } from "../agent-loop.ts";
import { connectToSandbox } from "./sandbox.service.ts";

import { MAX_REPLY_LENGTH } from "../execution/execution.service.ts";

type RunExecutionInput = {
  context: Parameters<typeof runAgentLoop>[0]["context"];
  signal: AbortSignal;
  memory: Parameters<typeof runAgentLoop>[0]["memory"];
  lease: Parameters<typeof runAgentLoop>[0]["lease"];
  onStreamEvent?: Parameters<typeof runAgentLoop>[0]["onStreamEvent"];
  sandbox?: {
    providerSandboxId: string;
    workingDirectory: string;
  };
};

export async function runExecution(
  input: RunExecutionInput,
): Promise<AgentLoopResult> {
  const {
    context,
    signal,
    memory,
    lease,
    onStreamEvent,
    sandbox: target,
  } = input;
  signal.throwIfAborted();

  if (context.mode === "resume" && !target) {
    throw new Error(
      "Resuming an approved tool call requires a prepared sandbox",
    );
  }

  const workspace = target && {
    sandbox: await connectToSandbox(target.providerSandboxId, signal),
    workingDirectory: target.workingDirectory,
  };

  const result = await runAgentLoop({
    context,
    memory,
    workspace,
    signal,
    lease,
    onStreamEvent,
  });
  signal.throwIfAborted();

  if (result.status === "completed") {
    if (result.reply.length > MAX_REPLY_LENGTH) {
      throw new Error("The assistant reply exceeds the execution reply limit");
    }

    // both paths save the final reply here.
    await memory.appendMessages([
      {
        role: "ASSISTANT",
        kind: "TEXT",
        content: { role: "assistant", content: result.reply },
      },
    ]);
  }

  return result;
}
