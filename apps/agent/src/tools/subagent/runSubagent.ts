import type { AgentRunJobData } from "@repo/redis";
import type Sandbox from "e2b";
import type { RunAgentLoop } from "../../agent-loop/agent-loop.type";
import { createSubagent, finishSubagent } from "./subagent.service";
import { commitWorkTree, createWorkTree } from "../../git-worktree/worktree";

export type SubagentParent = AgentRunJobData & {
  agentInstanceId: string;
  sandbox: Sandbox;
  workingDirectory: string;
  signal: AbortSignal;
};


type RunSubagentInput = {
  parent: SubagentParent;
  task: string;
  baseCommit: string;
  runAgentLoop: RunAgentLoop;
};


export const runSubagent = async ({
  parent,
  task,
  baseCommit,
  runAgentLoop
}: RunSubagentInput) => {
  const { runId, conversationId, sandbox, signal } = parent;

  const data = {
    runId,
    conversationId,
    parentAgentId: parent.agentInstanceId,
    signal
  }

  const child = await createSubagent({
    ...data,
    task
  })

  const childAgentId = child.id;
  let reply;
  let childCommit: string;

  try {
    const workingDirectory = await createWorkTree(
      parent,
      childAgentId,
      baseCommit
    );

    const childInput = {
      runId,
      conversationId,
      agentInstanceId: childAgentId,
      depth: child.depth,
      sandbox,
      sandboxId: sandbox.sandboxId,
      workingDirectory,
      signal
    };

    reply = await runAgentLoop(childInput);

    childCommit = await commitWorkTree(childInput);


  } catch (error) {
    signal.throwIfAborted();

    const reason = error instanceof Error ? error.message : "";

    //  the worker handle interruptions to the whole run
    if (["CANCEL_REQUESTED","LEASE_LOST","SANDBOX_LOST","SANDBOX_HEARTBEAT_TIMEOUT",].includes(reason)
    ){
      throw error;
    }

    const code = reason === "MAX_ITERATIONS_EXCEEDED" ? reason : "SUBAGENT_FAILED";

    await finishSubagent({
      ...data,
      childAgentId,
      status: "FAILED",
      error: code,
    });

    throw new Error(code);
  }

  await finishSubagent({
    ...data,
    childAgentId,
    status: "COMPLETED",
    reply,
  });

  return {
    childAgentId,
    childCommit,
    text: reply.text,
  };
}