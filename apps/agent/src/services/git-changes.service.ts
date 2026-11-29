import type { Sandbox } from "e2b";

const WORKSPACE = "/home/user/workspace";

export async function collectGitChanges(sandbox: Sandbox) {
  // Collect untracked files
  const addedResult = await sandbox.commands.run(
    "git ls-files --others --exclude-standard",
    { cwd: WORKSPACE }
  );

  const addedPaths = addedResult.stdout
    .split("\n")
    .filter(Boolean);

  const addedFiles = await Promise.all(
    addedPaths.map(async (path) => ({
      path,
      status: "ADDED" as const,
      content: await sandbox.files.read(`${WORKSPACE}/${path}`),
    }))
  );

  // Collect modified tracked files
  const modifiedResult = await sandbox.commands.run(
    "git diff --name-only",
    { cwd: WORKSPACE }
  );

  const modifiedPaths = modifiedResult.stdout
    .split("\n")
    .filter(Boolean);

  const modifiedFiles = await Promise.all(
    modifiedPaths.map(async (path) => {
      const diff = await sandbox.commands.run(
        `git diff -- "${path}"`,
        { cwd: WORKSPACE }
      );

      return {
        path,
        status: "MODIFIED" as const,
        diff: diff.stdout,
      };
    })
  );

  return [...addedFiles, ...modifiedFiles];
}