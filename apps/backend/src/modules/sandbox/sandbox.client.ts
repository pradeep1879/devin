import { mkdtemp, readFile, rm } from "node:fs/promises";
import Sandbox from "e2b"
import { join } from "node:path";
import { tmpdir } from "node:os";
import { downloadBundle } from "../project/project.storage";
import { ApiError } from "../../shared/errors/application-error";
import { writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

const SANDBOX_TIMEOUT_MS = 30 * 60 * 1000;

export const WORKSPACE_PATH = "/home/user/workspace"; // destination where we clone


export const createSandbox = async () => {
  const sandbox = await Sandbox.create({
    timeoutMs: SANDBOX_TIMEOUT_MS,

    network: {
      allowPublicTraffic: true,
      maskRequestHost: "localhost:${PORT}",
    },
  });

  try {
    await sandbox.commands.run(
      "apt-get update && apt-get install -y psmisc",
      {
        user: "root",
        timeoutMs: 120_000,
      }
    );

    return sandbox;
  } catch (error) {
    await sandbox.kill().catch(console.error);
    throw error;
  }
};


export const connectToSandbox = async (sandboxId: string) => {
  return await Sandbox.connect(sandboxId);
}


export const restoreSandboxWorkspace = async (
  sandbox: Sandbox,
  storageKey: string,
  branchName: string,
  commit: string
) => {
  const tempDirectory = await mkdtemp(
    join(tmpdir(), "cloud-agent")
  );

  const localBundlePath = join(
    tempDirectory,
    "project.bundle"
  );

  const sandboxBundlePath = "/tmp/project.bundle"; //source from which we clone

  try {
    await downloadBundle(storageKey, localBundlePath)

    const bundle = await readFile(localBundlePath); // readFile() returns a nodejs Buffer.

    //this code is responsible for transferring the Git bundle from S3 into the E2B sandbox, 
    // using our backend as an intermediate machine.
    await sandbox.files.write( 
      sandboxBundlePath, 
      bundle.buffer.slice(bundle.byteOffset, bundle.byteOffset + bundle.byteLength) as ArrayBuffer
    );

    

    await sandbox.commands.run(
      `git clone --no-checkout ${sandboxBundlePath} ${WORKSPACE_PATH}`
    );

    if(!/^conversation\/[a-f0-9-]{36}$/.test(branchName) || !/^[a-f0-9]{40}$/.test(commit)){
      throw new Error("Invalid branch name or commit");
    }

    await sandbox.commands.run(
      `git switch -C ${branchName} ${commit}`,
      {
        cwd: WORKSPACE_PATH
      }
    );

    return WORKSPACE_PATH;

  } finally {
    await rm(tempDirectory, {
      recursive: true,
      force: true,
    }).catch(console.error)

    await sandbox.files.remove(sandboxBundlePath).catch(console.error)
  }
}


export const pauseSandbox = async (sandbox:Sandbox) => {
  await sandbox.pause();
}


export const killSandbox = async (sandboxId: string) => {
  await Sandbox.kill(sandboxId);
}


export async function extendSandboxTimeout(
  sandbox: Sandbox
) {
  await sandbox.setTimeout(SANDBOX_TIMEOUT_MS);
}


export async function exportSandboxWorkspace(
  sandbox: Sandbox,
  localBundlePath: string,
  expectedCommit: string
): Promise<void> {

  const sandboxBundlePath =
    `/tmp/checkpoint-${randomUUID()}.bundle`;

  const options = {
    cwd: WORKSPACE_PATH,
  };

  try {

    // Create the Git bundle inside the sandbox.
    await sandbox.commands.run(
      `git bundle create ${sandboxBundlePath} --all`,
      options
    );

    // Verify that the bundle contains the expected HEAD.
    const head = await sandbox.commands.run(
      `git bundle list-heads ${sandboxBundlePath} HEAD`,
      options
    );

    if (head.stdout.trim() !== `${expectedCommit} HEAD`) {
      throw new Error(
        "Checkpoint bundle does not match the workspace commit"
      );
    }

    // Transfer the bundle from E2B to backend memory.
    const bundle = await sandbox.files.read(
      sandboxBundlePath,
      {
        format: "bytes",
      }
    );

    // Save the bundle on the backend filesystem.
    await writeFile(localBundlePath, bundle);

  } finally {

    // Remove the temporary bundle from E2B.
    await sandbox.files.remove(sandboxBundlePath)
      .catch(console.error);
  }
}



export async function commitSandboxWorkspace(
  sandbox: Sandbox,
  branchName: string
): Promise<string> {

  // validate the expected conversation branch.
  if (!/^conversation\/[a-f0-9-]{36}$/.test(branchName)) {
    throw new Error("Invalid conversation branch");
  }

  const options = {
    cwd: WORKSPACE_PATH,
  };

  // verify the currently checked-out branch.
  const branch = await sandbox.commands.run(
    "git branch --show-current",
    options
  );

  if (branch.stdout.trim() !== branchName) {
    throw new ApiError(400, "Unexpected workspace branch");
  }

  // stage all workspace changes.
  await sandbox.commands.run(
    "git add --all",
    options
  );

  // commit only when staged changes exist.
  await sandbox.commands.run(
    `git diff --cached --quiet || {
      status=$?

      if [ "$status" -ne 1 ]; then
        exit "$status"
      fi

      git -c user.name="Cloud Agent" \\
          -c user.email="agent@cloud-agent.local" \\
          -c core.hooksPath=/dev/null \\
          -c commit.gpgSign=false \\
          commit -m "Save agent changes"
    }`,
    options
  );

  // retrieve the latest commit SHA.
  const head = await sandbox.commands.run(
    "git rev-parse HEAD",
    options
  );

  return head.stdout.trim();
}