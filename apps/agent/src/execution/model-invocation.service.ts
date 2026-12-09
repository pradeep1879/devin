import { randomUUID } from "node:crypto";

import { callAgentModel } from "../lib/openrouter.ts";
import type { ExecutionLease } from "./execution.service.ts";
import { saveModelInvocation } from "./model-invocation.repository.ts";
import { retryExecutionWrite } from "./retry-execution-write.ts";

export async function invokeAgentModel(
  modelInput: Parameters<typeof callAgentModel>[0],
  lease: ExecutionLease,
  purpose: "AGENT_STEP" | "SUMMARY",
  signal: AbortSignal,
  onTextDelta?: Parameters<typeof callAgentModel>[2],
) {
  const invocation = {
    id: randomUUID(),
    provider: "openrouter",
    purpose,
    model: modelInput.model,
    startedAt: new Date(),
  };

  let response: Awaited<ReturnType<typeof callAgentModel>>;
  try {
    response = await callAgentModel(modelInput, signal, onTextDelta);
  } catch (error) {
    if (!signal.aborted) {
      try {
        await saveModelInvocation(lease, {
          ...invocation,
          status: "FAILED",
          finishedAt: new Date(),
          error: "Model request failed",
        });
      } catch {
        console.error("Could not record failed model invocation", {
          executionId: lease.executionId,
        });
      }
    }
    throw error;
  }

  const { usage } = response;
  const completed = {
    ...invocation,
    status: "COMPLETED" as const,
    finishedAt: new Date(),
    providerRequestId: response.id,
    inputTokens: usage?.inputTokens,
    outputTokens: usage?.outputTokens,
    cachedInputTokens: usage?.inputTokensDetails?.cachedTokens,
    cost: usage?.cost,
  };

  await retryExecutionWrite(
    () => saveModelInvocation(lease, completed),
    signal,
  );

  return response;
}
