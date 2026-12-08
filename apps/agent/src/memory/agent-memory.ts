import { randomUUID } from "node:crypto";
import { retryExecutionWrite } from "../execution/retry-execution-write.ts";
import {
  appendAgentMessages,
  upsertAgentMemory,
  type AgentMessageInput,
  type AgentMemoryInput,
} from "./agent-memory.service.ts";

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

      const receipt = await retryExecutionWrite(
        () =>
          appendAgentMessages({ executionId, workerId, leaseToken, messages }),
        signal,
      );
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

    async upsertNote(note: Omit<AgentMemoryInput, "memoryId">) {
      signal.throwIfAborted();

      // keep one id for the note even if the request needs a retry.
      const memoryId = randomUUID();
      const receipt = await retryExecutionWrite(
        () =>
          upsertAgentMemory({
            ...note,
            executionId,
            workerId,
            leaseToken,
            memoryId,
          }),
        signal,
      );
      signal.throwIfAborted();

      if (receipt.memoryId !== memoryId) {
        throw new Error("Agent memory receipt does not match the saved note");
      }

      return receipt;
    },
  };
}
