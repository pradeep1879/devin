import type Sandbox from "e2b";
import type { BashToolCall, ToolCall, ToolMessageContent } from "../../agent-loop/message.types";
import { CommandExitError, TimeoutError, type CommandHandle } from "e2b";



const COMMAND_TIMEOUT_MS = 60_000;


export type ExecuteToolInput = {
  call: ToolCall;
  sandbox: Sandbox;
  workingDirectory: string;
  signal: AbortSignal;
};



export const executeBash = async (
  call: BashToolCall,
  sandbox: Sandbox,
  workingDirectory: string,
  signal: AbortSignal
): Promise<ToolMessageContent> => {
  signal.throwIfAborted();
  
  const { callId, name } = call;
  const { command } = call.arguments;

  if (!command.trim()) {
    return {
      callId,
      name,
      error: { code: "INVALID_COMMAND", message: "Bash command is empty." },
    };
  }

  let handle: CommandHandle | undefined;
  let stopRequest: Promise<boolean> | undefined;

  function stopCommand() {
    if (!handle || stopRequest) return;

    //failed kill request must not replace the original cancellation reason.
    stopRequest = handle.kill().catch(() => false);
  }

  try {
    handle = await sandbox.commands.run(command, {
      cwd: workingDirectory,
      background: true,
      timeoutMs: COMMAND_TIMEOUT_MS,
    });

    //cancellation may have happened while E2B was starting the command.
    if (signal.aborted) {
      stopCommand();
      signal.throwIfAborted();
    }

    signal.addEventListener("abort", stopCommand, { once: true });

    const { stdout, stderr, exitCode } = await handle.wait();
    signal.throwIfAborted();

    return { callId, name, result: { stdout, stderr, exitCode } };

  } catch (error) {
    signal.throwIfAborted();

    //failed test or build is useful feedback for the model.
    if (error instanceof CommandExitError) {
      const { stdout, stderr, exitCode } = error;
      return { callId, name, result: { stdout, stderr, exitCode } };
    }

    if (handle && error instanceof TimeoutError) {
      stopCommand();
      return {
        callId,
        name,
        error: { code: "COMMAND_TIMEOUT", message: "Timed out waiting for the Bash command." },
      };
    }

    throw error;
  } finally {
    signal.removeEventListener("abort", stopCommand);
    if (stopRequest) await stopRequest;
  }
}


export async function executeTool({
  call,
  sandbox,
  workingDirectory,
  signal,
}: ExecuteToolInput): Promise<ToolMessageContent> {
  signal.throwIfAborted();

  if (call.name === "bash") {
    return executeBash(call, sandbox, workingDirectory, signal);
  }

  return {
    callId: call.callId,
    name: call.name,
    error: { code: "SUBAGENT_DISABLED", message: "Subagents are disabled." },
  };
}