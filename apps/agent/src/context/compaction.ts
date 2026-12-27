import { prepareAgentSummary, saveAgentSummary } from "./agentSummary";
import { loadAgentContextData } from "./buildAgentContext";
import { generateSummary } from "./generateSummary";
import { COMPACTION_THRESHOLD, MAX_SUMMARY_TOKENS } from "./compactAgentContext";

type CompactAgentContextInput = {
  conversationId: string;
  runId: string;
  agentInstanceId: string;
  workingDirectory: string;
  signal: AbortSignal;
  model: string;
};

export const  compactAgentContext = async (
  input: CompactAgentContextInput,
  totalTokens: number | null
): Promise<boolean> => {
  const { model, signal } = input;

  signal.throwIfAborted();

  // skip the database read if we're below the threshold
  if (totalTokens === null || totalTokens < COMPACTION_THRESHOLD) {
    return false;
  }

  const data = await loadAgentContextData(input);

  const batch = await prepareAgentSummary(data);

  signal.throwIfAborted();

  if (!batch) return false;

  // the model can take a while, so keep it outside the transaction
  const summary = await generateSummary({
    model,
    previousSummary: data.agent.summary,
    messagesToSummarize: batch.messagesToSummarize,
    userToKeep: batch.userMessageToKeep,
    maxTokens: MAX_SUMMARY_TOKENS,
    signal,
  });

  return saveAgentSummary({
    conversationId: input.conversationId,
    runId: input.runId,
    agentInstanceId: input.agentInstanceId,
    previousThroughSequence: data.agent.summaryThroughSequence,
    summaryThroughSequence: batch.summaryThroughSequence,
    summary,
    signal,
  });
}