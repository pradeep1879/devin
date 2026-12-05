import { connectToSandbox } from "./sandbox.service.ts";

const TEST_FILE = "cloud-agent-e2e.txt";
const TEST_CONTENT = "Cloud Agent checkpoint test";

export async function runExecution(input: {
  task: { instructions: string };
  signal: AbortSignal;
  sandbox?: {
    providerSandboxId: string;
    workingDirectory: string;
  };
}): Promise<string> {
  const { task, signal, sandbox: target } = input;
  signal.throwIfAborted();

  if (!target) {
    return `Test reply from the agent worker.\n\nTask received: ${task.instructions}`;
  }

  const sandbox = await connectToSandbox(target.providerSandboxId, signal);
  signal.throwIfAborted();

  // use the restored checkout and leave the commit to checkpoint.
  const result = await sandbox.commands.run(String.raw`
    set -eu

    if [ -L "$TEST_FILE" ]; then
      printf '%s\n' "Test path is a symlink" >&2
      exit 1
    fi

    if [ -e "$TEST_FILE" ]; then
      if [ -f "$TEST_FILE" ] && printf '%s\n' "$TEST_CONTENT" | cmp -s -- "$TEST_FILE" -; then
        printf '%s\n' "found"
        exit 0
      fi

      printf '%s\n' "Test path already exists with different content" >&2
      exit 1
    fi

    if git check-ignore -q -- "$TEST_FILE"; then
      printf '%s\n' "Git ignores the test file" >&2
      exit 1
    else
      status=$?
      [ "$status" -eq 1 ] || exit "$status"
    fi

    (set -C; printf '%s\n' "$TEST_CONTENT" > "$TEST_FILE")
    printf '%s\n' "created"
  `, {
    cwd: target.workingDirectory,
    envs: { TEST_FILE, TEST_CONTENT },
    timeoutMs: 10_000,
    signal,
  });

  signal.throwIfAborted();
  const status = result.stdout.trim();

  if (status === "created") {
    return `Created ${TEST_FILE} in the sandbox.`;
  }
  if (status === "found") {
    return `Found ${TEST_FILE} with the expected content.`;
  }

  throw new Error("Unexpected result from the sandbox test edit");
}