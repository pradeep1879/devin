import type { RunAgentLoop } from "../../agent-loop/agent-loop.type";
import type { SubagentToolCall, ToolMessageContent } from "../../agent-loop/message.types";
import { commitWorkTree, mergeWorkTree, removeWorkTree } from "../../git-worktree/worktree";
import { runSubagent, type SubagentParent } from "./runSubagent";
import { MAX_CHILDREN } from "./subagent.service";


type ExecuteSubagentsInput = {
  parent: SubagentParent;
  calls: SubagentToolCall[];
  runAgentLoop: RunAgentLoop;
};

const childErrors = new Map([
  [
    "SUBAGENT_LIMIT",
    "This parent has reached its child limit.",
  ],
  [
    "SUBAGENT_DEPTH_LIMIT",
    "This agent cannot delegate any deeper.",
  ],
  [
    "EMPTY_SUBAGENT_TASK",
    "Give the subagent a task.",
  ],
  [
    "MAX_ITERATIONS_EXCEEDED",
    "The child reached its iteration limit.",
  ],
  [
    "SUBAGENT_FAILED",
    "The child failed. Its changes were not merged.",
  ],
]);



export const executeSubagents = async ({
  parent,
  calls,
  runAgentLoop
}: ExecuteSubagentsInput): Promise<ToolMessageContent[]> => {
  parent.signal.throwIfAborted();

  if (calls.length === 0) return [];

  const baseCommit = await commitWorkTree(parent);
  const jobs = calls.map(async (call, index) => {
    if (index >= MAX_CHILDREN) throw new Error("SUBAGENT_LIMIT");

    return runSubagent({
      parent,
      task: call.arguments.task,
      baseCommit,
      runAgentLoop,
    });
  });

  const settled = await Promise.allSettled(jobs);
  parent.signal.throwIfAborted();

  // check the whole batch before changing the parent
  const outcomes = settled.map((item) => {
    if (item.status === "fulfilled") return item.value;

    const reason: unknown = item.reason;
    if (!(reason instanceof Error)) throw reason;
    const message = childErrors.get(reason.message);
    if (!message) throw reason;
    return { error: { code: reason.message, message } };
  });


  const results: ToolMessageContent[] = [];

  // allsettled keeps the original call order
  for (const [index, outcome] of outcomes.entries()) {
    parent.signal.throwIfAborted();
    const { callId } = calls[index]!;

    if ("error" in outcome) {
      results.push({ callId, name: "subagent", error: outcome.error });
      continue;
    }

    const { childAgentId, childCommit, text } = outcome;
    const conflicts = await mergeWorkTree(parent, baseCommit, childCommit);

    if (conflicts !== null) {
      results.push({
        callId,
        name: "subagent",
        error: {
          code: "MERGE_CONFLICT",
          message: `Child ${childAgentId} was not merged. Inspect commit ${childCommit}. Conflicting files:\n${conflicts}`,
        },
      });
      continue;
    }

    try {
      const removed = await removeWorkTree(
        parent,
        childAgentId,
        childCommit
      );

      if (!removed) {
        console.warn(`Skipped cleanup for ../agent-${childAgentId}`);
      }
    } catch (error) {
      parent.signal.throwIfAborted();

      console.warn(`Cleanup failed for ../agent-${childAgentId}`, error);
    }

    
    results.push({ callId, name: "subagent", result: { childAgentId, text } });
  }

  return results;
}