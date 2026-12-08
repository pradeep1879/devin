import { Sandbox, type SandboxOpts } from "e2b";
import { env } from "../../config/env";

export async function createSandbox(options: Omit<SandboxOpts, "apiKey"> = {}) {
  const sandbox = await Sandbox.create({
    ...options,
    apiKey: env.e2bApiKey,
  });

  return sandbox;
}

export async function terminateSandbox(sandboxId: string) {
  await Sandbox.kill(sandboxId, {
    apiKey: env.e2bApiKey,
  });
}
