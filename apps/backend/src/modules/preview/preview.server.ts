import Sandbox, { CommandExitError } from "e2b";
import { WORKSPACE_PATH } from "../sandbox/sandbox.client";
import { setTimeout as delay } from "node:timers/promises";
import { ApiError } from "../../shared/errors/application-error";
import z from "zod";

const dependencies = z.record(
  z.string(),
  z.string()
).optional();

const packageSchema = z.object({
  scripts: z.object({
    dev: z.string().trim().min(1)
  }),
  dependencies,
  devDependencies: dependencies,
});

export type PreviewProject = {
  framework: "next" | "vite";
  packageManager: "npm" | "bun";
  hasLockfile: boolean;
}
const PREVIEW_PORT = 3000;
const PREVIEW_PID_FILE = "/tmp/cloud-agent-preview.pid";
const startingPreviews = new Map<string, Promise<string>>();

export const detectProjectType = async (
  sandbox: Sandbox
): Promise<PreviewProject> => {
  const entries = await sandbox.files.list(
    WORKSPACE_PATH,
    { depth: 1 }
  );

  const files = entries.filter((entry) => entry.type === "file").map((entry) => entry.name);
  if(!files.includes("package.json")){
    throw new ApiError(404, "No package.json found in the project root")
  }

  const content = await sandbox.files.read(
    `${WORKSPACE_PATH}/package.json`
  );

  console.log(content)
  let manifest: unknown;
  try {
    manifest = JSON.parse(content);
    console.log("manifest from detecProjecType", manifest)
  } catch (error) {
    throw new ApiError(400, "Invalid JSON in package.json")
  }

  const result = packageSchema.safeParse(manifest);
  if(!result.success){
    throw new ApiError(400, "Check the dev script and dependencies in package.json");
  }

  const pkg = result.data;
  const deps = {
    ...pkg.dependencies,
    ...pkg.devDependencies
  }

  const [command, argument] = pkg.scripts.dev.split(/\s+/);
  let framework: PreviewProject["framework"]
  
  if(deps.next && command === "next" && argument === "dev" ) {
    framework = "next";
  } else if (deps.vite && command === "vite" && (!argument || argument.startsWith("-"))) {
    framework = "vite";
  } else {
    throw new ApiError(422,"Preview supports next dev or vite in the root dev script");
  }


  const bunLock = files.includes("bun.lock") || files.includes("bun.lockb");

  const npmLock = files.includes("package-lock.json");

  if(files.includes("pnpm-lock.yaml") ||files.includes("yarn.lock")) {
    throw new ApiError(422, "Preview currently supports npm and Bun projects only");
  }

  if (bunLock && npmLock) {
    throw new ApiError(422,"Found both Bun and npm lockfiles");
  }

  return {
    framework,
    packageManager: bunLock ? "bun" : "npm",
    hasLockfile: bunLock || npmLock,
  };

}

export const installDependencies = async (
  sandbox: Sandbox,
  project: PreviewProject
) => {
  const modules = `${WORKSPACE_PATH}/node_modules`;
  const executable = `${modules}/.bin/${project.framework}`

  if(await sandbox.files.exists(executable)){
    return;
  }

  let command: string;
  if(project.packageManager === "bun"){
    command = "bun install --frozen-lockfile"; // prevents bun from updating the existing lockfile
  } else if(!project.hasLockfile){
    command = "npm install --no-save --package-lock=false";
  } else if(await sandbox.files.exists(modules)){
    command = "npm install --no-save";
  }else {
    command = "npm ci";
  }

  try {
    await sandbox.commands.run(command, {
      cwd: WORKSPACE_PATH,
      background: false,
      timeoutMs: 5 * 60_000
    });
  } catch (error) {
    if (!(error instanceof CommandExitError)) {
      throw error;
    }

    throw new ApiError(422, `${command} failed with exit code ${error.exitCode}`);
  }

  if (!(await sandbox.files.exists(executable))) {
    throw new ApiError(422, `Missing ${project.framework} executable after installation`);
  }
}

export async function isPreviewServerResponding(
  sandbox: Sandbox
): Promise<boolean> {
  const url = `http://127.0.0.1:${PREVIEW_PORT}/`;

  try {
    //  404 or 500 means the server answered
    await sandbox.commands.run(
      `curl -q -sS --noproxy 127.0.0.1 --max-time 5 -o /dev/null ${url}`,
      { timeoutMs: 10_000 }
    );

    return true;

  } catch (error) {
    if (error instanceof CommandExitError && error.exitCode === 7) {
      return false;
    }

    throw error;
  }
}

async function readPreviewPid(sandbox: Sandbox) {
  if (!(await sandbox.files.exists(PREVIEW_PID_FILE))) {
    return null;
  }

  const pid = Number(
    await sandbox.files.read(PREVIEW_PID_FILE)
  );

  const commands = await sandbox.commands.list();

  if(commands.some((command) => command.pid === pid && command.cwd === WORKSPACE_PATH )){
    return pid;
  }

  // a crashed command can leave its pid file behind
  await sandbox.files.remove(PREVIEW_PID_FILE);

  return null;
}

async function getListenerPid(sandbox: Sandbox) {
  const { stdout } = await sandbox.commands.run(
    `ss -H -ltnp 'sport = :${PREVIEW_PORT}'`
  );
  const output = stdout.trim();
  if (!output) return null;

  const pids = output.match(/\bpid=\d+/g);
  if (pids?.length !== 1 || output.includes("\n")) {
    throw new ApiError(409, "Cannot identify a single owner of the preview port");
  }
  return Number(pids[0]?.replace("pid=", ""));
}

async function ownsListener(sandbox: Sandbox, pid: number, listenerPid: number) {
  if (listenerPid === pid) return true;

  // npm may have started the server as a child process
  const { stdout } = await sandbox.commands.run(`pstree -plT ${pid}`);
  return stdout.includes(`(${listenerPid})`);
}

export async function isPreviewServerRunning(sandbox: Sandbox): Promise<boolean> {
  const pid = await readPreviewPid(sandbox);
  let listenerPid = await getListenerPid(sandbox);

  if (pid && !listenerPid) {
    await delay(1_000);
    listenerPid = await getListenerPid(sandbox);
    if (!listenerPid) throw new ApiError(409, "Preview is still starting. Try again shortly.");
  }

  if (!listenerPid) return false;
  if (!pid || !(await ownsListener(sandbox, pid, listenerPid))) {
    throw new ApiError(409, `Port ${PREVIEW_PORT} is already in use`);
  }

  if (!(await isPreviewServerResponding(sandbox))) {
    throw new ApiError(409, "Preview stopped responding. Try again shortly.");
  }
  return true;
}

export async function waitForPreviewServer(
  sandbox: Sandbox
): Promise<void> {
  const deadline = Date.now() + 30_000;

  while (Date.now() < deadline) {
    if (await isPreviewServerResponding(sandbox)) return;

    await delay(1_000);
  }

  throw new ApiError(504, "Preview server did not respond within 30 seconds");
}

async function launchPreviewServer(
  sandbox: Sandbox
): Promise<string> {
  const host = sandbox.getHost(PREVIEW_PORT);
  const url = `https://${host}`;

  if (await isPreviewServerRunning(sandbox)) {
    return url;
  }

  const project = await detectProjectType(sandbox);

  await installDependencies(sandbox, project);

  const dev = project.packageManager === "bun" ? "bun run dev" : "npm run dev --";

  const isVite = project.framework === "vite";

  const flags = isVite
    ? `--host 0.0.0.0 --port ${PREVIEW_PORT} --strictPort`
    : `--hostname 0.0.0.0 --port ${PREVIEW_PORT}`;

  const handle = await sandbox.commands.run(
    `${dev} ${flags}`,
    {
      cwd: WORKSPACE_PATH,
      background: true,
      timeoutMs: 0,
      retainOutput: false,
      envs: isVite
        ? { __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS: host }
        : {},
    }
  );

  try {
    await sandbox.files.write(
      PREVIEW_PID_FILE,
      String(handle.pid)
    );

    await waitForPreviewServer(sandbox);

    // another process might have grabbed the port during install
    const listenerPid = await getListenerPid(sandbox);

    if (!listenerPid || !(await ownsListener(sandbox, handle.pid, listenerPid))) {
      throw new ApiError(409,"Could not verify the preview server on port " + PREVIEW_PORT);
    }

    return url;
  } catch (error) {
    await handle.kill().catch(cleanupError =>
      console.error("Preview cleanup failed", cleanupError)
    );

    throw error;
  } finally {
    await handle.disconnect();
  }
}

export function startPreviewServer(
  sandbox: Sandbox
): Promise<string> {
  const { sandboxId } = sandbox;

  const pending = startingPreviews.get(sandboxId);

  if (pending) return pending;

  const startup = launchPreviewServer(sandbox).finally(() => {
    startingPreviews.delete(sandboxId);
  });

  startingPreviews.set(sandboxId, startup);

  return startup;
}


