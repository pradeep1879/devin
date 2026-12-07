import axios, { type AxiosResponse } from "axios";
import type { AgentLoopResult } from "../agent-loop";
import type { JSONType } from "zod";

type ExecutionLeaseBody = {
  workerId: string;
  leaseToken: string;
};

type SandboxSessionBody = ExecutionLeaseBody & {
  sandboxSessionId: string;
  workspaceLeaseToken: string;
};

type PendingApprovalResult = Extract<
  AgentLoopResult,
  { status: "approval_required" }
>;

type PauseForApprovalBody = SandboxSessionBody &
  Pick<PendingApprovalResult, "approval" | "transcript"> & {
    approvalId: string;
  };

export type AgentMessageInput = {
  id: string;
  role: "SYSTEM" | "USER" | "ASSISTANT" | "TOOL";
  kind: "INSTRUCTION" | "TEXT" | "TOOL_CALL" | "TOOL_RESULT" | "DELEGATION_RESULT";
  // keep the transcript item in the shape we'll need to replay it.
  content: Record<string, JSONType>;
};

type ExecutionApiRequest = {
  executionId: string;
  signal?: AbortSignal;
} & (
  | { action: "claim"; body: { workerId: string } }
  | { action: "heartbeat" | "context"; body: ExecutionLeaseBody }
  | { action: "pause-for-approval"; body: PauseForApprovalBody }
  | { action: "complete"; body: ExecutionLeaseBody & { reply: string } }
  | {
      action: "fail";
      body: ExecutionLeaseBody & {
        errorCode: "EXECUTION_FAILED" | "EXECUTION_TIMEOUT";
      };
    }
  | { action: "sandbox/prepare"; body: ExecutionLeaseBody }
  | { action: "sandbox/checkpoint" | "sandbox/stop"; body: SandboxSessionBody }

  | {
    action: "messages";
    body: ExecutionLeaseBody & { messages: readonly AgentMessageInput[] };
  }
);

const EXECUTION_API_TIMEOUT_MS = {
  claim: 5_000,
  heartbeat: 5_000,
  complete: 5_000,
  "pause-for-approval": 10_000,
  fail: 5_000,
  context: 5_000,
  messages: 10_000,
  "sandbox/prepare": 8 * 60_000,
  "sandbox/checkpoint": 7 * 60_000,
  "sandbox/stop": 60_000,
} satisfies Record<ExecutionApiRequest["action"], number>;





export async function callExecutionApi<TResult>(
  request: ExecutionApiRequest,
  parseData: (data: unknown) => TResult,
): Promise<TResult> {
  const backendUrl = process.env.BACKEND_URL?.trim();
  const agentSecret = process.env.AGENT_SECRET?.trim();

  if (!backendUrl || !agentSecret) {
    throw new Error("BACKEND_URL and AGENT_SECRET are required for the agent worker");
  }

  const executionId = encodeURIComponent(request.executionId);
  const url = new URL(
    `/api/v1/internal/executions/${executionId}/${request.action}`,
    backendUrl,
  );

  // either the deadline or the worker can cancel this call.
  const timeout = AbortSignal.timeout(EXECUTION_API_TIMEOUT_MS[request.action]);
  const signal = request.signal
    ? AbortSignal.any([request.signal, timeout])
    : timeout;

  let response: AxiosResponse<unknown>;

  try {
    response = await axios.post<unknown>(url.toString(), request.body, {
      headers: {
        authorization: `Bearer ${agentSecret}`,
        "content-type": "application/json",
      },
      signal,
      maxRedirects: 0, // keep the worker token on the intended endpoint.
      validateStatus: () => true,
    });
  } catch (error) {
    if (signal.aborted) {
      throw signal.reason;
    }

    // axios errors can include request headers.
    const code = axios.isAxiosError(error) ? error.code : undefined;
    throw Object.assign(
      new Error(`Execution ${request.action} request failed before receiving a response`),
      { code },
    );
  }

  if (response.status < 200 || response.status >= 300) {
    throw Object.assign(
      new Error(`Execution ${request.action} request failed (${response.status})`),
      { statusCode: response.status },
    );
  }

  const payload = response.data;
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("success" in payload) ||
    payload.success !== true ||
    !("data" in payload)
  ) {
    throw new Error(`Invalid response from execution ${request.action} endpoint`);
  }

  // each caller checks the data it expects from its route.
  return parseData(payload.data);
}