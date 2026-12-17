import { mkdtemp, readFile, rm } from "node:fs/promises";
import Sandbox from "e2b"
import { join } from "node:path";
import { tmpdir } from "node:os";
import { downloadBundle } from "../project/project.storage";

const SANDBOX_TIMEOUT_MS = 30 * 60 * 1000;

export const WORKSPACE_PATH = "/home/user/workspace"; // destination where we clone


export const createSandbox = async () => {
  const sandbox = await Sandbox.create({
    timeoutMs: SANDBOX_TIMEOUT_MS
  });

  return sandbox;
}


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

