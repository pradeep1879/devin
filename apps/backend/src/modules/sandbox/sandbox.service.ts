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


export async function cloneRepository(
  sandbox: Sandbox,
  cloneUrl: string,
  branch: string,
  token: string,
) {
  const askPassScript = `#!/bin/sh

  case "$1" in
    *Username*)
      printf '%s\\n' "x-access-token"
      ;;
    *Password*)
      printf '%s\\n' "$GIT_PASSWORD"
      ;;
    *)
      exit 1
      ;;
  esac
  `;

  await sandbox.files.write("/tmp/git-askpass.sh", askPassScript);

  await sandbox.commands.run("chmod +x /tmp/git-askpass.sh");

  const result = await sandbox.commands.run(
    `GIT_ASKPASS=/tmp/git-askpass.sh GIT_TERMINAL_PROMPT=0 git clone --branch "${branch}" --single-branch "${cloneUrl}" /home/user/workspace`,
    {
      envs: {
        GIT_PASSWORD: token,
      },
      timeoutMs: 120_000,
    },
  );

  return {
    directory: "/home/user/workspace",
    output: result.stdout,
  };
}