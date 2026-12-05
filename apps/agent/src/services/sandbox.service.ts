import { Sandbox } from "e2b";
import { bash } from "../tools/bash";
import { agentLoop } from "../agent-loop";
import { collectGitChanges } from "./git-changes.service";

export async function connectToSandbox(sandboxId: string, signal?: AbortSignal) {
  const sandbox = await Sandbox.connect(sandboxId, {signal, requestTimeoutMs: 15_000 });

  return sandbox;
}

export async function testSandboxConnection(sandboxId: string, task: string) {
  const sandbox = await connectToSandbox(sandboxId);

  const result = await agentLoop(sandbox, task);

  const result1 = await collectGitChanges(sandbox)

  console.log("Collect Git changes: ", result1);
  console.log("Bash tool called", result);

}