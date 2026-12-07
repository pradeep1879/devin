import type { FunctionCallItem, InputsUnion1, OutputFunctionCallItem } from "@openrouter/sdk/models";
import type { Sandbox } from "e2b";
import { z } from "zod";

import { buildModelInput } from "./context/context-builder.ts";
import { callAgentModel } from "./lib/openrouter.ts";
import type { createAgentMemoryStore } from "./memory/agent-memory.ts";
import { executeToolCall, type ToolCallResult } from "./tools/execute-tool-call.ts";
import { convertOutputItemToInput, extractFinalAssistantText } from "./tools/helper.ts";
import { createToolRegistry } from "./tools/tool-registry.ts";

const MAX_MODEL_TURNS = 12;
const MAX_TOOL_CALLS = 16;
const transcriptContentSchema = z.record(z.string(), z.json());

function toMemoryContent(item: InputsUnion1) {
  // drop undefined fields the same way the http request does.
  return transcriptContentSchema.parse(JSON.parse(JSON.stringify(item)));
}

type AgentLoopContext = Parameters<typeof buildModelInput>[0] & {
  mode?: "fresh";
  config: { allowedTools: readonly string[] };
};

type ApprovalDecision = Extract<
  ToolCallResult,
  { type: "approval_required" }
>["decision"];

type ResumeAgentLoopContext = Pick<AgentLoopContext, "config"> & {
  mode: "resume";
  resume: Pick<ApprovalDecision, "scope" | "requestedCommand"> & {
    toolCall: OutputFunctionCallItem;
    transcript: readonly InputsUnion1[];
  };
};

export type AgentLoopResult =
  | { status: "completed"; reply: string }
  | {
      status: "approval_required";
      approval: Extract<ToolCallResult, { type: "approval_required" }>;
      transcript: InputsUnion1[];
    };

export async function runAgentLoop(input: {
  context: AgentLoopContext | ResumeAgentLoopContext;
  sandbox: Sandbox;
  workingDirectory: string;
  signal: AbortSignal;
  memory: ReturnType<typeof createAgentMemoryStore>;
}): Promise<AgentLoopResult> {

  const { context, sandbox, workingDirectory, signal, memory } = input;
  signal.throwIfAborted();

  const registry = createToolRegistry(context.config.allowedTools);
  const startInput =
    context.mode === "resume"
      ? {
          model: context.config.model,
          instructions: context.config.systemPrompt,
          // take a copy since we add new calls and results to it.
          input: [...context.resume.transcript],
        }
      : buildModelInput(context);

  const modelInput = {
    ...startInput,
    tools: [...registry.values()],
    parallelToolCalls: false,
  };

  const seenCallIds = new Set<string>();
  let pendingCalls: OutputFunctionCallItem[] = [];
  let approvedCall: Parameters<typeof executeToolCall>[0]["approvedCall"];

  if (context.mode === "resume") {
    const { resume } = context;
    const unanswered = new Map<string, FunctionCallItem>();

    // every saved result takes its call out of the pending list.
    for (const item of modelInput.input) {
      if (item.type === "function_call") {
        if (!item.callId.trim() || seenCallIds.has(item.callId)) {
          throw new Error("Saved transcript has a missing or duplicate tool call id");
        }
        seenCallIds.add(item.callId);
        unanswered.set(item.callId, item);
      } else if (item.type === "function_call_output") {
        if (!unanswered.delete(item.callId)) {
          throw new Error("Saved tool result has no pending call");
        }
      }
    }

    if (seenCallIds.size > MAX_TOOL_CALLS) {
      throw new Error("Saved transcript exceeds the tool call limit");
    }

    const [firstPending] = unanswered.values();
    if (
      !firstPending ||
      firstPending.callId !== resume.toolCall.callId ||
      firstPending.name !== resume.toolCall.name ||
      firstPending.arguments !== resume.toolCall.arguments
    ) {
      throw new Error("Approval does not match the next pending tool call");
    }

    pendingCalls = [...unanswered.values()].map((call) => {
      if (call.status != null && call.status !== "completed") {
        throw new Error("Saved tool call is incomplete");
      }

      return {
        type: call.type,
        callId: call.callId,
        name: call.name,
        arguments: call.arguments,
        status: call.status === "completed" ? "completed" : undefined,
      };
    });

    approvedCall = {
      callId: firstPending.callId,
      scope: resume.scope,
      requestedCommand: resume.requestedCommand,
    };
  }

  for (let remainingTurns = MAX_MODEL_TURNS; remainingTurns > 0; remainingTurns--) {
    // finish pending calls before asking the model what to do next.
    for (const toolCall of pendingCalls) {
      const approval = approvedCall?.callId === toolCall.callId
        ? approvedCall
        : undefined;

      const result = await executeToolCall({
        toolCall,
        registry,
        sandbox,
        workingDirectory,
        signal,
        approvedCall: approval,
      });

      if (approval) approvedCall = undefined;

      if (result.type === "approval_required") {
        return {
          status: "approval_required",
          approval: result,
          transcript: modelInput.input,
        };
      }

      // save the result before the next model request can use it.
      await memory.appendMessages([{
        role: "TOOL",
        kind: "TOOL_RESULT",
        content: toMemoryContent(result),
      }]);

      modelInput.input.push(result);
    }

    signal.throwIfAborted();
    const response = await callAgentModel(modelInput, signal);
    pendingCalls = response.output.filter((item) => item.type === "function_call");

    if (pendingCalls.length === 0) {
      return { status: "completed", reply: extractFinalAssistantText(response.output) };
    }

    // leave a turn for the model to read the tool results.
    if (remainingTurns === 1) break;

    if (seenCallIds.size + pendingCalls.length > MAX_TOOL_CALLS) {
      throw new Error("Agent tool call limit reached");
    }

    for (const { callId } of pendingCalls) {
      if (!callId.trim() || seenCallIds.has(callId)) {
        throw new Error("Agent received a missing or duplicate tool call id");
      }
      seenCallIds.add(callId);
    }

    const turnItems = response.output.map(convertOutputItemToInput);

    // save the model's turn before running any of its calls.
    await memory.appendMessages(turnItems.map((item) => ({
      role: "ASSISTANT",
      kind: item.type === "function_call" ? "TOOL_CALL" : "TEXT",
      content: toMemoryContent(item),
    })));

    modelInput.input.push(...turnItems);
  }

  throw new Error("Agent model turn limit reached");
}
