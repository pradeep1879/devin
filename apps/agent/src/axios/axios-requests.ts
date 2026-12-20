import axios from "axios";
import { sandboxApi } from "./axios-client";
import type { AgentRunJobData } from "@repo/redis";

export const  post = async (
   path: string,
  { runId, conversationId }: AgentRunJobData,
  signal: AbortSignal,
) => {
  signal.throwIfAborted();

  let data: unknown;

  try {
    const response = await sandboxApi.post<unknown>(
      path,
      { runId, conversationId },
      { signal },
    );

    data = response.data;

  } catch (error) {
    signal.throwIfAborted();

    if (!axios.isAxiosError(error)) {
      throw error;
    }

    const reason = error.response?.status ?? error.code ?? "network error";

    throw new Error(`Sandbox ${path} failed (${reason})`);
  }
  signal.throwIfAborted();

  return data;
}