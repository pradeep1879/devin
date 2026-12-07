import { Sandbox } from "e2b";

export async function connectToSandbox(sandboxId: string, signal?: AbortSignal) {
  return Sandbox.connect(sandboxId, { signal, requestTimeoutMs: 15_000 });
}
