import type { AgentRunJobData } from "@repo/redis";
import type { RunAgentLoop } from "../agent-loop/agent-loop.type";
import { prepareSandbox, releaseSandbox, saveSandboxWorkspace } from "../sandbox/sandbox-client";
import { startSandboxHeartbeat } from "../sandbox/sandbox-heartbeat";
import { consumePendingMessages } from "./consumePendingMessages";
import { completeAgentRunIfIdle } from "./completeAgentRunIfIdle";

export function createProcessAgentRun(
  runAgentLoop: RunAgentLoop
) {

  return async function processAgentRun(
    data: AgentRunJobData,
    runSignal: AbortSignal
  ): Promise<"COMPLETED"> {

    const workspace = await prepareSandbox(
      data,
      runSignal
    );

    const sandboxHeartbeat = startSandboxHeartbeat(
      data,
      runSignal
    );

    const { signal } = sandboxHeartbeat;

    //
    try {
      while (true) {

        const messages = await consumePendingMessages(
          data,
          signal
        );

        const first = messages[0];

        if (!first) {
          throw new Error("No pending messages for agent run");
        }

        signal.throwIfAborted();

        const reply = await runAgentLoop({
          runId: data.runId,
          conversationId: data.conversationId,
          agentInstanceId: first.agentInstanceId,
          sandboxId: workspace.sandboxId,
          workingDirectory: workspace.workingDirectory,
          signal,
        });

        // checkpoint and completion logic will go here.
        signal.throwIfAborted();

        if (reply.agentInstanceId !== first.agentInstanceId) {
          throw new Error("STALE_REPLY");
        }

        await saveSandboxWorkspace(data, signal);

        await releaseSandbox(data, signal);

        const result = await completeAgentRunIfIdle(
          data,
          reply,
          signal
        );

        if (result === "COMPLETED") {
          return result;
        }
      }
    } finally {
      await sandboxHeartbeat.stop();
    }
  };
}