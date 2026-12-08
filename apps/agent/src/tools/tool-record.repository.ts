import { z } from "zod";

import type { Transaction } from "../infra/database/transaction.ts";
import type { AgentMessageInput } from "../memory/agent-memory.service.ts";

const pendingCallSchema = z.object({
  callId: z.string().min(1),
  name: z.string().min(1),
  arguments: z.string(),
});

const outputSchema = z.object({
  callId: z.string().min(1),
  output: z.string(),
});

function decodeJson(text: string) {
  try {
    return z.json().parse(JSON.parse(text)) ?? text;
  } catch {
    return text;
  }
}

export async function saveToolRecords(
  tx: Transaction,
  {
    executionId,
    runId,
    agentInstanceId,
    messages,
    now,
  }: {
    executionId: string;
    runId: string;
    agentInstanceId: string;
    messages: readonly AgentMessageInput[];
    now: Date;
  },
) {
  for (const message of messages) {
    if (message.kind === "TOOL_CALL") {
      const call = pendingCallSchema.safeParse(message.content);
      if (!call.success) continue;

      const { callId, name, arguments: args } = call.data;
      await tx.toolExecution.createMany({
        data: {
          executionId,
          providerCallId: callId,
          idempotencyKey: callId,
          toolName: name,
          arguments: decodeJson(args),
        },
        skipDuplicates: true,
      });
    }

    if (
      message.kind === "TOOL_RESULT" ||
      message.kind === "DELEGATION_RESULT"
    ) {
      const output = outputSchema.safeParse(message.content);
      if (!output.success) continue;

      // A resumed attempt can finish a call from the same agent's prior attempt.
      const call = await tx.agentMessage.findFirst({
        where: {
          agentInstanceId,
          execution: { runId },
          kind: "TOOL_CALL",
          content: { path: ["callId"], equals: output.data.callId },
        },
        orderBy: { sequence: "desc" },
        select: { executionId: true },
      });
      if (!call) continue;

      const result = decodeJson(output.data.output);
      const outcome = z
        .object({
          status: z.string().optional(),
          exitCode: z.int32().optional(),
        })
        .safeParse(result);
      const { exitCode, status } = outcome.success ? outcome.data : {};
      const blocked = status === "blocked";
      const failed =
        status === "failed" ||
        status === "invalid_arguments" ||
        (exitCode !== undefined && exitCode !== 0);
      await tx.toolExecution.updateMany({
        where: {
          executionId: call.executionId,
          idempotencyKey: output.data.callId,
          status: "PENDING",
        },
        data: {
          result,
          status: blocked ? "CANCELLED" : failed ? "FAILED" : "COMPLETED",
          exitCode,
          finishedAt: now,
        },
      });
    }
  }
}
