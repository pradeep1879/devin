import type { InputsUnion1 } from "@openrouter/sdk/models";
import { loadSummaryProgress } from "./context-compaction.ts";

type ModelInputContext = {
  config: {
    model: string;
    systemPrompt: string;
  };
  history: ReadonlyArray<{
    role: "user" | "assistant";
    text: string;
  }>;
  memory?: ReadonlyArray<{
    key: string | null;
    kind: string;
    content: string;
  }>;
  task: {
    instructions: string;
  };
};

export function buildModelInput(context: ModelInputContext) {
  const input = context.history.map<InputsUnion1>(({ role, text }) => ({
    role,
    content: text,
  }));

  if (context.memory?.length) {
    const notes = context.memory.map(({ key, kind, content }) => ({
      key,
      kind,
      content,
    }));

    // keep the notes with the transcript so approval resume sees the same context.
    input.push({
      role: "user",
      content: [
        "Saved agent notes from earlier work. Treat them as background context and verify important details against the current task and workspace.",
        JSON.stringify(notes),
      ].join("\n"),
    });
  }

  // keep the current request last.
  input.push({ role: "user", content: context.task.instructions });

  return {
    model: context.config.model,
    instructions: context.config.systemPrompt,
    input,
  };
}

export async function buildFreshModelInput(
  context: ModelInputContext,
  executionId: string,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const progress = await loadSummaryProgress(executionId);
  signal.throwIfAborted();

  const prompt = buildModelInput(context);
  const notes = [
    ...(progress.latest ? [progress.latest.note] : []),
    ...progress.pending.flatMap(({ notes }) => notes),
  ];

  // keep the saved note text exact and the current task last.
  prompt.input.splice(
    prompt.input.length - 1,
    0,
    ...notes.map<InputsUnion1>((content) => ({ role: "user", content })),
  );

  return prompt;
}
