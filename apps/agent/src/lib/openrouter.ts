import { OpenRouter } from "@openrouter/sdk";
import type { OpenResponsesResult } from "@openrouter/sdk/models";
import { OpenRouterError } from "@openrouter/sdk/models/errors";

import type { buildModelInput } from "../context/context-builder.ts";

export const openRouter = new OpenRouter({
  apiKey: process.env.OPENROUTER_API_KEY!,
});

export const MODEL = "openrouter/free";

const MODEL_REQUEST_TIMEOUT_MS = 60_000;

export async function callAgentModel(
  modelInput: ReturnType<typeof buildModelInput>,
  signal: AbortSignal,
): Promise<OpenResponsesResult> {
  // stop waiting if the worker loses its lease or the call takes too long.
  const requestSignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(MODEL_REQUEST_TIMEOUT_MS),
  ]);
  requestSignal.throwIfAborted();

  let response: OpenResponsesResult;
  try {
    response = await openRouter.responses.send(
      { responsesRequest: { ...modelInput, stream: false } },
      {
        signal: requestSignal,
        // a silent retry can send the same model request twice.
        retries: { strategy: "none" },
      },
    );
  } catch (error) {
    // keep the original lease or timeout reason if the sdk wraps it.
    requestSignal.throwIfAborted();

    if (error instanceof OpenRouterError) {
      throw new Error(`OpenRouter request failed (HTTP ${error.statusCode})`);
    }

    throw new Error("OpenRouter model request failed");
  }
  requestSignal.throwIfAborted();

  if (response.status !== "completed") {
    throw new Error(`OpenRouter returned ${response.status} for the model turn`);
  }

  return response;
}