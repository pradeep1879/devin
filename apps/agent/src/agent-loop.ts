import { randomUUID } from "node:crypto";

import type {
  FunctionCallItem,
  InputsUnion1,
  OutputFunctionCallItem,
} from "@openrouter/sdk/models";
import { z } from "zod";

import {
  buildFreshModelInput,
  type buildModelInput,
} from "./context/context-builder.ts";
import { createContextCompactor } from "./context/context-compaction.ts";
import { loadRunToolCallIds } from "./context/context-compaction.repository.ts";
import { invokeAgentModel } from "./execution/model-invocation.service.ts";
import type { createAgentMemoryStore } from "./memory/agent-memory.ts";
import type { RunStreamEvent } from "./streaming/run-stream.repository.ts";
import {
  executeToolCall,
  type ToolCallResult,
} from "./tools/execute-tool-call.ts";
import {
  convertOutputItemToInput,
  extractFinalAssistantText,
} from "./tools/helper.ts";
import { createToolRegistry } from "./tools/tool-registry.ts";

const MAX_MODEL_TURNS = 12;
const MAX_TOOL_CALLS = 16;
const transcriptContentSchema = z.record(z.string(), z.json());

function toMemoryContent(item: InputsUnion1) {
  // drop undefined fields before storing the transcript.
  return transcriptContentSchema.parse(JSON.parse(JSON.stringify(item)));
}

type AgentLoopContext = Parameters<typeof buildModelInput>[0] & {
  mode?: "fresh";
  config: { allowedTools: readonly string[] } & NonNullable<
    Parameters<typeof createToolRegistry>[1]
  >;
};

type ApprovalDecision = Extract<
  ToolCallResult,
  { type: "approval_required" }
>["decision"];

type ResumeAgentLoopContext = Pick<AgentLoopContext, "config" | "task"> & {
  mode: "resume";
  resume: Pick<ApprovalDecision, "scope" | "requestedCommand"> & {
    toolCall: OutputFunctionCallItem;
    transcript: readonly InputsUnion1[];
  };
};

export type AgentLoopResult =
  | { status: "completed"; reply: string }
  | {
      status: "waiting_for_child";
      childExecutionId: string;
      transcript: InputsUnion1[];
    }
  | {
      status: "approval_required";
      approval: Extract<ToolCallResult, { type: "approval_required" }>;
      transcript: InputsUnion1[];
    };

type TextStreamEvent = Extract<
  RunStreamEvent,
  { type: "text.delta" | "text.reset" }
>;


export async function runAgentLoop(input: {
  context:
    | AgentLoopContext
    | ResumeAgentLoopContext
    | (Pick<AgentLoopContext, "config" | "task"> & {
        mode: "delegation_resume";
        resume: {
          transcript: readonly InputsUnion1[];
          toolResult: {
            type: "function_call_output";
            callId: string;
            output: string;
          };
        };
      });
  workspace?: Parameters<typeof executeToolCall>[0]["workspace"];
  signal: AbortSignal;
  memory: ReturnType<typeof createAgentMemoryStore>;
  lease: Parameters<typeof createContextCompactor>[1];
  onStreamEvent?: (
    event: TextStreamEvent,
    signal: AbortSignal,
  ) => void | Promise<void>;
}): Promise<AgentLoopResult> {
  const { context, workspace, signal, memory, lease, onStreamEvent } = input;
  signal.throwIfAborted();

  const registry = createToolRegistry(
    workspace ? context.config.allowedTools : [],
    {
      canDelegate: context.config.canDelegate,
      childDefinitions: context.config.childDefinitions,
    },
  );
  const isResuming =
    context.mode === "resume" || context.mode === "delegation_resume";

  const startInput = isResuming
    ? {
        model: context.config.model,
        instructions: context.config.systemPrompt,
        // copy the transcript since the loop adds to it.
        input: [...context.resume.transcript],
      }
    : await buildFreshModelInput(context, lease.executionId, signal);

  const modelInput = {
    ...startInput,
    tools: [...registry.values()],
    parallelToolCalls: false,
  };

  const compactor = createContextCompactor(
    modelInput,
    lease,
    signal,
    context.task.instructions,
  );

  const seenCallIds = new Set<string>();
  let pendingCalls: OutputFunctionCallItem[] = [];
  let approvedCall: Parameters<typeof executeToolCall>[0]["approvedCall"];

  if (isResuming) {
    const unanswered = new Map<string, FunctionCallItem>();

    // each saved output closes its matching call.
    for (const item of modelInput.input) {
      if (item.type === "function_call") {
        if (!item.callId.trim() || seenCallIds.has(item.callId)) {
          throw new Error(
            "Saved transcript has a missing or duplicate tool call id",
          );
        }

        seenCallIds.add(item.callId);
        unanswered.set(item.callId, item);
      } else if (item.type === "function_call_output") {
        if (!unanswered.delete(item.callId)) {
          throw new Error("Saved tool result has no pending call");
        }
      }
    }

    for (const callId of await loadRunToolCallIds(lease.executionId)) {
      seenCallIds.add(callId);
    }

    if (seenCallIds.size > MAX_TOOL_CALLS) {
      throw new Error("Saved transcript exceeds the tool call limit");
    }

    const [firstPending] = unanswered.values();

    if (context.mode === "delegation_resume") {
      const { toolResult } = context.resume;

      if (
        !firstPending ||
        firstPending.name !== "delegate_task" ||
        firstPending.callId !== toolResult.callId ||
        (firstPending.status != null && firstPending.status !== "completed")
      ) {
        throw new Error(
          "Child result does not match the next pending delegation",
        );
      }

      // the child already did this work, so take it out of the queue.
      unanswered.delete(toolResult.callId);
    } else {
      const { resume } = context;

      if (
        !firstPending ||
        firstPending.callId !== resume.toolCall.callId ||
        firstPending.name !== resume.toolCall.name ||
        firstPending.arguments !== resume.toolCall.arguments
      ) {
        throw new Error("Approval does not match the next pending tool call");
      }

      approvedCall = {
        callId: firstPending.callId,
        scope: resume.scope,
        requestedCommand: resume.requestedCommand,
      };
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

    if (context.mode === "delegation_resume") {
      const { toolResult } = context.resume;

      // save it in the parent's new attempt before the model reads it.
      await memory.appendMessages([
        {
          role: "TOOL",
          kind: "DELEGATION_RESULT",
          content: toMemoryContent(toolResult),
        },
      ]);

      compactor.append([toolResult]);

      if (!pendingCalls.length) {
        await compactor.completeToolBatch();
      }
    }
  }

  for (
    let remainingTurns = MAX_MODEL_TURNS;
    remainingTurns > 0;
    remainingTurns--
  ) {
    // finish pending calls before asking the model what to do next.
    for (const toolCall of pendingCalls) {
      const approval =
        approvedCall?.callId === toolCall.callId ? approvedCall : undefined;

      const result = await executeToolCall({
        toolCall,
        registry,
        workspace,
        memory,
        lease,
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

      if (result.type === "waiting_for_child") {
        // the child will supply the missing tool result when the parent resumes.
        return {
          status: "waiting_for_child",
          childExecutionId: result.childExecutionId,
          transcript: modelInput.input,
        };
      }

      await memory.appendMessages([
        {
          role: "TOOL",
          kind: "TOOL_RESULT",
          content: toMemoryContent(result),
        },
      ]);

      compactor.append([result]);
    }

    if (pendingCalls.length) await compactor.completeToolBatch();

    signal.throwIfAborted();
    const turnId = randomUUID();
    let streamedText = false;

    const response = await invokeAgentModel(
      modelInput,
      lease,
      "AGENT_STEP",
      signal,
      onStreamEvent
        ? async (text, modelSignal) => {
            await onStreamEvent(
              { type: "text.delta", turnId, text },
              modelSignal,
            );
            streamedText = true;
          }
        : undefined,
    );
    pendingCalls = response.output.filter(
      (item) => item.type === "function_call",
    );

    if (pendingCalls.length === 0) {
      return {
        status: "completed",
        reply: extractFinalAssistantText(response.output),
      };
    }

    if (streamedText) {
      await onStreamEvent?.({ type: "text.reset", turnId }, signal);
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
    await memory.appendMessages(
      turnItems.map((item) => ({
        role: "ASSISTANT",
        kind: item.type === "function_call" ? "TOOL_CALL" : "TEXT",
        content: toMemoryContent(item),
      })),
    );

    compactor.append(turnItems);
  }

  throw new Error("Agent model turn limit reached");
}
