import { Sandbox } from "e2b"
import { posix } from "node:path";

type WorkTree = {
  sandbox: Sandbox;
  workingDirectory: string;
  signal: AbortSignal;
}


export const commitWorkTree = async ({
  sandbox,
  workingDirectory,
  signal
}: WorkTree): Promise<string> => { // return the latest git commit sha asynchronously.
  signal.throwIfAborted();

  const { stdout } = await sandbox.commands.run(
    `
    set -e

    # don't stage conflict markers
    if git rev-parse --verify --quiet MERGE_HEAD >/dev/null; then
      echo "merge still in progress" >&2
      exit 1
    fi

    git diff --quiet --diff-filter=U

    git add --all
    staged=$(git diff --cached --name-only)

    if [ -n "$staged" ]; then
      git -c user.name="Cloud Agent" \\
          -c user.email="agent@cloud-agent.local" \\
          -c core.hooksPath=/dev/null \\
          -c commit.gpgSign=false \\
          commit --quiet -m "Save agent changes"
    fi

    # a child merge may have already moved head
    git rev-parse HEAD
    `,
    { cwd: workingDirectory }
  );

  const commit = stdout.trim();
  if (!/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error("INVALID_COMMIT");
  }

  return commit;
}


export const createWorkTree = async (
  { sandbox, workingDirectory, signal }: WorkTree,
  childAgentId: string,
  baseCommit: string,
): Promise<string> => {
  signal.throwIfAborted();

  if (!/^[a-zA-Z0-9-]+$/.test(childAgentId)) {
    throw new Error("INVALID_AGENT_ID");
  }

  if (!/^[0-9a-f]{40}$/.test(baseCommit)) {
    throw new Error("INVALID_COMMIT");
  }
  // we should keep everycheckout outside the parent's directory
  const relativePath = `../agent-${childAgentId}`;
  const { stdout } = await sandbox.commands.run(
    `git -c core.hooksPath=/dev/null worktree add --detach ${relativePath} ${baseCommit}`,
    { cwd: workingDirectory, signal }
  );

  signal.throwIfAborted();
  return posix.join(workingDirectory, relativePath)
}


export const mergeWorkTree = async (
  { sandbox, workingDirectory, signal }: WorkTree,
  baseCommit: string,
  childCommit: string,
): Promise<string | null> => {
  signal.throwIfAborted();

  if(!/^[0-9a-f]{40}$/.test(baseCommit) ||!/^[0-9a-f]{40}$/.test(childCommit)){
    throw new Error("INVALID_COMMIT");
  }

  if (childCommit === baseCommit) {
    return null;
  }

  const { stdout } = await sandbox.commands.run(
    `
      set -e

      # start clean so we can safely abort this merge
      changes=$(git status --porcelain)
      if [ -n "$changes" ] || git rev-parse --verify --quiet MERGE_HEAD >/dev/null; then
        echo "parent worktree is not clean" >&2
        exit 1
      fi

      git merge-base --is-ancestor ${baseCommit} HEAD
      git merge-base --is-ancestor ${baseCommit} ${childCommit}

      if git -c user.name="Cloud Agent" \\
            -c user.email="agent@cloud-agent.local" \\
            -c core.hooksPath=/dev/null \\
            -c commit.gpgSign=false \\
            merge --ff --no-edit --no-overwrite-ignore ${childCommit} >/dev/null; then
        exit 0
      fi

      # capture the paths before abort clears the conflict
      git rev-parse --verify --quiet MERGE_HEAD >/dev/null
      files=$(git diff --name-only --diff-filter=U)
      git -c core.hooksPath=/dev/null merge --abort >/dev/null
      test -n "$files"
      printf '%s' "$files"
    `,
    { cwd: workingDirectory, signal },
  );
  signal.throwIfAborted();

  return stdout || null
}

function childPath(childAgentId: string) {
  if (!/^[a-zA-Z0-9-]+$/.test(childAgentId)) {
    throw new Error("INVALID_AGENT_ID");
  }

  return `../agent-${childAgentId}`;
}


export const removeWorkTree = async(
  { sandbox, workingDirectory, signal }: WorkTree,
  childAgentId: string,
  childCommit: string,
): Promise<boolean> => {
   signal.throwIfAborted();

  const relativePath = childPath(childAgentId);

  if (!/^[0-9a-f]{40}$/.test(childCommit)) {
    throw new Error("INVALID_COMMIT");
  }

  const { stdout } = await sandbox.commands.run(  
    `
    set -e

    child="${relativePath}"

    if [ ! -d "$child" ] || [ "$child" -ef . ]; then
      exit 0
    fi

    # keep the checkout if anything changed after the merge
    current=$(git -C "$child" rev-parse HEAD)

    if [ "$current" != "${childCommit}" ]; then
      exit 0
    fi

    # only these ignored folders can go with the worktree
    changes=$(git -C "$child" status --porcelain --ignored=matching --untracked-files=normal)

    while IFS= read -r entry; do
      case "$entry" in
        ""|"!! node_modules/"|"!! dist/"|"!! .next/") continue ;;
        *) exit 0 ;;
      esac
    done <<EOF
    $changes
    EOF

    if [ "$current" != "${childCommit}" ] || [ -n "$changes" ]; then
      exit 0
    fi

    # the parent must already contain this commit
    if git merge-base --is-ancestor "$current" HEAD; then
      git worktree remove "$child"
      printf 'removed'
    fi
    `,
    {
      cwd: workingDirectory,
      signal,
    },
  );

  signal.throwIfAborted();

  return stdout.trim() === "removed";
}
