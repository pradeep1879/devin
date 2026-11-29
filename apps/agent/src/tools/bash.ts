import type { Sandbox } from "e2b";

const WORKSPACE = "/home/user/workspace";

export async function bash(
  sandbox: Sandbox,
  command: string,
): Promise<string> {
  const result = await sandbox.commands.run(command, {
    cwd: WORKSPACE,
    timeoutMs: 120_000,
  });

  return result.stdout;
}