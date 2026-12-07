import { CommandExitError, type CommandHandle, type Sandbox } from "e2b";

import type { ToolPermissionDecision } from "./tool-permission.ts";

const COMMAND_TIMEOUT_MS = 120_000;

type BashResult = { stdout: string; stderr: string; exitCode: number };

export async function bash(input: {
  sandbox: Sandbox;
  workingDirectory: string;
  decision: Extract<ToolPermissionDecision, { status: "allowed" }>;
  signal: AbortSignal;
}): Promise<BashResult> {
  const { sandbox, workingDirectory, decision, signal } = input;
  const commandSignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(COMMAND_TIMEOUT_MS),
  ]);
  commandSignal.throwIfAborted();

  let handle: CommandHandle | undefined;

  try {
    // let bash run the whole chain in one workspace.
    handle = await sandbox.commands.run(decision.command, {
      cwd: workingDirectory,
      shell: ["/bin/bash", "--noprofile", "--norc", "-c"],
      envs: { BASH_ENV: "/dev/null" },
      background: true,
      requestTimeoutMs: 15_000,
      timeoutMs: COMMAND_TIMEOUT_MS,
      signal: commandSignal,
    });

    commandSignal.throwIfAborted();
    const { stdout, stderr, exitCode } = await handle.wait();
    commandSignal.throwIfAborted();

    return { stdout, stderr, exitCode };
  } catch (error) {
    // a failed test still has output the agent can use.
    if (!commandSignal.aborted && error instanceof CommandExitError) {
      return { stdout: error.stdout, stderr: error.stderr, exitCode: error.exitCode };
    }

    if (handle && handle.exitCode === undefined) {
      try {
        // the command signal may already be aborted.
        await sandbox.commands.kill(handle.pid, { requestTimeoutMs: 5_000 });
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], "Could not stop the sandbox command");
      }
    }

    commandSignal.throwIfAborted();
    throw error;
  }
}