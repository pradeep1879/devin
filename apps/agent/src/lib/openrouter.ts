import { OpenRouter } from "@openrouter/sdk";
import type { OpenResponsesResult } from "@openrouter/sdk/models";
import { OpenRouterError } from "@openrouter/sdk/models/errors";

import type { buildModelInput } from "../context/context-builder.ts";

const openRouter = new OpenRouter({
  apiKey: process.env.OPENROUTER_API_KEY!,
});

const MODEL_REQUEST_TIMEOUT_MS = 60_000;



export async function callAgentModel(
  modelInput: ReturnType<typeof buildModelInput>,
  signal: AbortSignal,
  onTextDelta?: (delta: string, signal: AbortSignal) => void | Promise<void>,
): Promise<OpenResponsesResult> {
  const requestSignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(MODEL_REQUEST_TIMEOUT_MS),
  ]);
  requestSignal.throwIfAborted();

  const options = {
    signal: requestSignal,
    retries: { strategy: "none" as const },
  };

  let response: OpenResponsesResult | undefined;

  try {
    if (onTextDelta) {
      const stream = await openRouter.responses.send(
        { responsesRequest: { ...modelInput, stream: true } },
        options,
      );

      const assistantMessageIds = new Set<string>();

      for await (const event of stream) {
        requestSignal.throwIfAborted();

        if (event.type === "response.completed") {
          response = event.response;
          break;
        }

        if (
          event.type === "response.failed" ||
          event.type === "response.incomplete" ||
          event.type === "error"
        ) {
          break;
        }

        if (event.type === "response.output_item.added") {
          const { item } = event;
          if (
            item.type === "message" &&
            item.role === "assistant" &&
            item.phase !== "commentary"
          ) {
            assistantMessageIds.add(item.id);
          }
        } else if (
          event.type === "response.output_text.delta" &&
          assistantMessageIds.has(event.itemId) &&
          event.delta
        ) {
          await onTextDelta(event.delta, requestSignal);
        }
      }
    } else {
      response = await openRouter.responses.send(
        { responsesRequest: { ...modelInput, stream: false } },
        options,
      );
    }
  } catch (error) {
    requestSignal.throwIfAborted();

    if (error instanceof OpenRouterError) {
      throw new Error(`OpenRouter request failed (HTTP ${error.statusCode})`);
    }

    throw new Error("OpenRouter model request failed");
  }

  requestSignal.throwIfAborted();

  if (!response || response.status !== "completed") {
    throw new Error("OpenRouter did not complete the model turn");
  }

  return response;
}
