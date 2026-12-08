import type {
  FunctionCallItem,
  FunctionCallOutputItem,
  InputsUnion1,
} from "@openrouter/sdk/models";
import { z } from "zod";
import {
  findSummaryCheckpoint,
  persistCompaction,
} from "./context-compaction.repository.ts";
import type { ExecutionLease } from "../execution/execution.service.ts";
import { randomUUID } from "node:crypto";
import {
  conversationSummarySchema,
  maybeSummarizeConversation,
} from "./context-summarization.ts";

const summaryProgressSchema = z.object({
  pending: z
    .array(
      z.object({
        checkpointId: z.uuid(),
        notes: z.array(z.string()),
      }),
    )
    .default([]),
  latest: z
    .object({
      kind: z.literal("conversation-summary"),
      schemaVersion: z.literal(1),
      throughCompactionId: z.uuid(),
      summary: conversationSummarySchema,
      note: z.string(),
    })
    .optional(),
});

type SummaryProgress = z.infer<typeof summaryProgressSchema>;

const DEFAULT_MAX_CHARS = 48_000;
const LARGE_TOOL_CHARS = 2_000;
const jsonObject = z.record(z.string(), z.json());

function parseObject(text: string) {
  try {
    return jsonObject.parse(JSON.parse(text));
  } catch {
    return undefined;
  }
}

function describeTool(call: FunctionCallItem, result: FunctionCallOutputItem) {
  if (
    typeof result.output !== "string" ||
    call.arguments.length + result.output.length < LARGE_TOOL_CHARS
  )
    return;

  const args = parseObject(call.arguments);
  const output = parseObject(result.output);
  if (!output) return;

  if (
    call.name === "bash" &&
    typeof args?.command === "string" &&
    typeof output.exitCode === "number"
  ) {
    const command = args.command.trim().split("\n", 1)[0] ?? "";
    // recognize simple file reads and redirects without guessing at shell scripts.
    const file =
      /^(?:cat|head|tail)\s+(?:--\s+|>\s*)?(?:"([^"]+)"|'([^']+)'|([\w./-]+))(?=\s*(?:<<|$))/.exec(
        command,
      );
    const path = file?.[1] ?? file?.[2] ?? file?.[3];
    const patchPaths =
      output.exitCode === 0 && /^apply_patch\s+<</.test(command)
        ? Array.from(
            args.command.matchAll(
              /^\*\*\* (?:Add File:|Update File:|Move to:) ([^\r\n]+)$/gm,
            ),
            ([, file]) => file,
          )
            .filter((file): file is string => Boolean(file))
            .slice(0, 12)
        : [];
    return {
      tool: "bash",
      command: command.slice(0, 300),
      path,
      patchPaths: patchPaths.length ? patchPaths : undefined,
      exitCode: output.exitCode,
      stdoutTail:
        !path && typeof output.stdout === "string"
          ? output.stdout.slice(-400)
          : undefined,
      stderrTail:
        typeof output.stderr === "string"
          ? output.stderr.slice(-400)
          : undefined,
    };
  }

  if (
    call.name === "read_file" ||
    call.name === "write_file" ||
    call.name === "edit_file"
  ) {
    const path = output.path ?? args?.path;
    if (
      typeof path === "string" &&
      path.trim() &&
      (output.status === "ok" ||
        output.status === "success" ||
        output.success === true)
    ) {
      return { tool: call.name, path, status: "completed" };
    }
  }
}

function compactOlderTools(
  input: readonly InputsUnion1[],
  checkpointId: string,
) {
  const compacted: InputsUnion1[] = [];
  const notes: string[] = [];
  const pending = new Map<string, FunctionCallItem>();
  const records = new Map<
    string,
    NonNullable<ReturnType<typeof describeTool>>
  >();
  let start = 0;

  for (const [index, item] of input.entries()) {
    if (item.type === "function_call") pending.set(item.callId, item);
    if (item.type !== "function_call_output") continue;

    const call = pending.get(item.callId);
    if (!call) continue;
    pending.delete(item.callId);
    const record = describeTool(call, item);
    if (record) records.set(item.callId, record);

    // keep the newest batch in full and only replace pairs in closed batches.
    if (pending.size || index === input.length - 1) continue;
    const batch = input.slice(start, index + 1);
    const remaining = batch.filter(
      (entry) =>
        (entry.type !== "function_call" &&
          entry.type !== "function_call_output") ||
        !records.has(entry.callId),
    );
    const dropReasoning =
      records.size > 0 &&
      !remaining.some(({ type }) => type === "function_call");
    compacted.push(
      ...(dropReasoning
        ? remaining.filter(({ type }) => type !== "reasoning")
        : remaining),
    );
    if (records.size) {
      const content = `Earlier completed tool work [${checkpointId}]. Read the workspace paths for current code.\n${JSON.stringify([...records.values()])}`;
      compacted.push({ role: "user", content });
      notes.push(content);
    }
    records.clear();
    start = index + 1;
  }

  compacted.push(...input.slice(start));
  return { transcript: compacted, notes };
}

export function createContextCompactor(
  modelInput: { model: string; input: InputsUnion1[] },
  lease: ExecutionLease,
  signal: AbortSignal,
  task: string,
) {
  const threshold = Number(
    process.env.AGENT_CONTEXT_MAX_CHARS ?? DEFAULT_MAX_CHARS,
  );
  if (!Number.isSafeInteger(threshold) || threshold <= 0) {
    throw new Error("AGENT_CONTEXT_MAX_CHARS must be a positive integer");
  }
  let promptChars = JSON.stringify(modelInput).length;

  return {
    append(items: readonly InputsUnion1[]) {
      for (const item of items) {
        promptChars +=
          JSON.stringify(item).length + (modelInput.input.length ? 1 : 0);
        modelInput.input.push(item);
      }
    },

    async completeToolBatch() {
      if (promptChars <= threshold) return;

      const checkpointId = randomUUID();
      const { transcript: compacted, notes } = compactOlderTools(
        modelInput.input,
        checkpointId,
      );
      const size = JSON.stringify({ ...modelInput, input: compacted }).length;
      if (size >= promptChars) return;

      const progress = await loadSummaryProgress(lease.executionId);
      const pending = [...progress.pending, { checkpointId, notes }];
      const newCompactionNotes = pending.flatMap((entry) => entry.notes);
      const result = await maybeSummarizeConversation({
        model: modelInput.model,
        task,
        previousSummary: progress.latest?.summary,
        newCompactionNotes,
        compactionsSinceSummary: pending.length,
        throughCompactionId: checkpointId,
        lease,
        signal,
      });

      let transcript = compacted;
      let summaryProgress: SummaryProgress = { ...progress, pending };
      let nextSize = size;

      if (result) {
        const coveredNotes = new Set(newCompactionNotes);
        if (progress.latest) coveredNotes.add(progress.latest.note);

        // match only notes emitted by the compactor and the previous summary.
        const isCoveredNote = (item: InputsUnion1) =>
          "role" in item &&
          item.role === "user" &&
          "content" in item &&
          typeof item.content === "string" &&
          coveredNotes.has(item.content);

        const first = compacted.findIndex(isCoveredNote);
        if (first >= 0) {
          const note = {
            ...result.note,
            content: `${result.note.content}\n[summary through ${checkpointId}]`,
          };
          const summarized = compacted.filter((item) => !isCoveredNote(item));
          summarized.splice(first, 0, note);
          const summarizedSize = JSON.stringify({
            ...modelInput,
            input: summarized,
          }).length;

          if (summarizedSize < size) {
            transcript = summarized;
            nextSize = summarizedSize;
            summaryProgress = {
              pending: [],
              latest: { ...result.state, note: note.content },
            };
          }
        }
      }

      const state = {
        kind: "context-compaction",
        schemaVersion: 1,
        transcript,
        summaryProgress,
      };
      await persistCompaction(
        lease,
        signal,
        checkpointId,
        jsonObject.parse(JSON.parse(JSON.stringify(state))),
      );
      modelInput.input = transcript;
      promptChars = nextSize;
    },
  };
}

export async function loadSummaryProgress(
  executionId: string,
): Promise<SummaryProgress> {
  const checkpoint = await findSummaryCheckpoint(executionId);
  const state = jsonObject.parse(checkpoint?.state ?? {});
  return summaryProgressSchema.parse(state.summaryProgress ?? {});
}
