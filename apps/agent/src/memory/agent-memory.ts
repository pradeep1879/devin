import { randomUUID } from "node:crypto";

import {
  callExecutionApi,
  type AgentMessageInput,
} from "../services/execution-api.ts";
import { appendAgentMessagesResultSchema } from "../workers/execution-helper.ts";

export function createAgentMemoryStore(input: {
  executionId: string;
  workerId: string;
  leaseToken: string;
  signal: AbortSignal;
}) {
  const { executionId, workerId, leaseToken, signal } = input;

  return {
    async appendMessages(entries: readonly Omit<AgentMessageInput, "id">[]) {
      signal.throwIfAborted();

      // make the ids once and keep a copy of the batch for both requests.
      const messages = entries.map(({ role, kind, content }) => ({
        id: randomUUID(),
        role,
        kind,
        content: structuredClone(content),
      }));

      const request = {
        executionId,
        signal,
        action: "messages" as const,
        body: { workerId, leaseToken, messages },
      };

      const save = () => callExecutionApi(
        request,
        (data) => appendAgentMessagesResultSchema.parse(data),
      );

      const receipt = await save().catch((error: unknown) => {
        signal.throwIfAborted();

        const retryable = error instanceof Error && (
          error.name === "TimeoutError" ||
          "code" in error ||
          ("statusCode" in error &&
            typeof error.statusCode === "number" &&
            error.statusCode >= 500 &&
            error.statusCode < 600)
        );

        if (!retryable) throw error;

        // the backend may have saved the batch before the response was lost.
        return save();
      });

      signal.throwIfAborted();

      // match the receipt to the batch before the loop acts on it.
      if (
        receipt.messages.length !== messages.length ||
        receipt.messages.some(({ id }, index) => id !== messages[index]?.id)
      ) {
        throw new Error("Agent message receipt does not match the saved batch");
      }

      return receipt;
    },
  };
}