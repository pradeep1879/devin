import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Sandbox } from "e2b";
import { z } from "zod";

import { env } from "../../config/env.ts";
import { prisma } from "../../infra/database/client.ts";
import { runGit } from "../../infra/git/project-git.repository.ts";
import { ApiError } from "../../shared/errors/application-error.ts";
import { renewExecutionLeaseSchema } from "../agent-run/execution.validation.ts";
import { resolveExecutionStartRevision } from "../runs/run.policy.ts";
import { saveWorkspaceCheckpoint } from "../workspaces/workspace-checkpoint.service.ts";

const exportInputSchema = renewExecutionLeaseSchema.extend({
  sandboxSessionId: z.string().uuid(),
  workspaceLeaseToken: renewExecutionLeaseSchema.shape.leaseToken,
});

const commitShaSchema = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
const startSchema = z.object({
  workspaceStart: z.object({
    commitSha: commitShaSchema,
    revisionId: z.string().uuid().nullable(),
  }),
});

const MAX_BUNDLE_BYTES = 100 * 1024 * 1024;

export async function exportSandboxCheckpoint(input: z.input<typeof exportInputSchema>) {
  const parsed = exportInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid checkpoint export",);
  }

  const {
    executionId,
    workerId,
    leaseToken,
    sandboxSessionId,
    workspaceLeaseToken,
  } = parsed.data;

  const checkpointId = executionId;
  const execution = await prisma.agentExecution.findFirst({
    where: { id: executionId, workerId, leaseToken },
    select: {
      workspaceId: true,
      effectiveConfig: true,
      run: { select: { projectId: true } },
    },
  });

  if (!execution?.workspaceId) {
    throw new ApiError(409, "Execution claim has no workspace");
  }

  const start = startSchema.safeParse(execution.effectiveConfig);
  if (!start.success) {
    throw new ApiError(409, "Execution has no pinned Git revision");
  }

  const { commitSha: baseSha, revisionId: baseRevisionId } = start.data.workspaceStart;
  const workspaceId = execution.workspaceId;
  const storageDir = env.projectGitStorageDir.trim();

  if (!isAbsolute(storageDir)) {
    throw new ApiError(503, "PROJECT_GIT_STORAGE_DIR must be an absolute path");
  }

  const gitDir = `--git-dir=${join(storageDir, `${execution.run.projectId}.git`)}`;
  const checkpointRef = `refs/cloud-agent/checkpoints/${workspaceId}/${checkpointId}`;
  const exportRef = `refs/cloud-agent/exports/${checkpointId}`;
  const gitOptions = {
    encoding: "utf8" as const,
    timeout: 120_000,
    env: {
      PATH: process.env.PATH,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_TERMINAL_PROMPT: "0",
    },
  };
  const shortGitOptions = { ...gitOptions, timeout: 2_000 };

  async function save() {
    const result = await saveWorkspaceCheckpoint({
      executionId,
      workerId,
      leaseToken: input.leaseToken,
      workspaceLeaseToken: input.workspaceLeaseToken,
      checkpointId,
      expectedRevisionId: baseRevisionId,
      expectedCommitSha: baseSha,
    });

    return { saved: true as const, ...result };
  }

  // keep locks around the local ref update and leave transfer outside.
  async function checkSession(candidateSha?: string) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "AgentExecution" WHERE "id" = ${executionId} FOR UPDATE
      `;
      await tx.$queryRaw`
        SELECT "id" FROM "Workspace" WHERE "id" = ${workspaceId} FOR UPDATE
      `;

      const { stdout } = await runGit(
        "git",
        [gitDir, "for-each-ref", "--format=%(refname) %(objectname)", checkpointRef],
        shortGitOptions,
      );
      const existing = stdout
        .split("\n")
        .find((line) => line.startsWith(`${checkpointRef} `));

      if (existing) {
        if (candidateSha && existing.slice(checkpointRef.length + 1) !== candidateSha) {
          throw new ApiError(409, "Checkpoint ref already points to a different commit");
        }
        return null;
      }

      const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`
        SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
      `;
      if (!clock) {
        throw new Error("Could not read the database clock");
      }

      const now = clock.now;
      const workspace = await tx.workspace.findFirst({
        where: {
          id: workspaceId,
          activeWriterExecutionId: executionId,
          writeLeaseToken: workspaceLeaseToken,
          writeLeaseExpiresAt: { gt: now },
          executions: {
            some: {
              id: executionId,
              workerId,
              leaseToken,
              status: "RUNNING",
              leaseExpiresAt: { gt: now },
            },
          },
        },
        select: {
          id: true,
          workingDirectory: true,
          baseCommitSha: true,
          currentRevisionId: true,
          currentRevision: { select: { workspaceId: true, commitSha: true } },
          sandboxSessions: {
            where: {
              id: sandboxSessionId,
              providerId: "E2B",
              status: "RUNNING",
              restoredRevisionId: baseRevisionId,
            },
            select: { providerSandboxId: true },
          },
        },
      });

      const providerSandboxId = workspace?.sandboxSessions[0]?.providerSandboxId;
      if (!workspace || !providerSandboxId) {
        throw new ApiError(409, "Sandbox session or workspace lease was lost");
      }

      const current = resolveExecutionStartRevision(workspace);
      if (current.commitSha !== baseSha || current.revisionId !== baseRevisionId) {
        throw new ApiError(409, "The workspace draft moved during checkpoint export");
      }

      if (candidateSha) {
        // the empty old value makes this a create-only ref update.
        await runGit(
          "git",
          [gitDir, "update-ref", "--no-deref", checkpointRef, candidateSha, ""],
          shortGitOptions,
        );
      }

      return { providerSandboxId, workingDirectory: workspace.workingDirectory };
    });
  }

  const session = await checkSession();

  // git already has the commit, even if the database save was interrupted.
  if (!session) {
    return save();
  }

  const e2bOptions = { apiKey: env.e2bApiKey, requestTimeoutMs: 30_000 };
  const info = await Sandbox.getInfo(session.providerSandboxId, e2bOptions);
  if (info.state !== "running" || info.metadata.sandboxSessionId !== sandboxSessionId) {
    throw new ApiError(409, "Sandbox session does not match the reservation");
  }

  const sandbox = await Sandbox.connect(session.providerSandboxId, e2bOptions);
  const attemptId = randomUUID();
  const remoteBundle = `/tmp/cloud-agent-checkpoint-${attemptId}.bundle`;
  const stagingRef = `refs/cloud-agent/incoming/${attemptId}`;
  const tempDir = await mkdtemp(join(tmpdir(), "cloud-agent-checkpoint-"));
  const bundlePath = join(tempDir, "checkpoint.bundle");

  try {
    // the sandbox ref keeps retries tied to the original commit.
    const result = await sandbox.commands.run(`
      set -eu
      test "$(cat .git/cloud-agent-restore)" = "$RESTORE_MARKER"
      exec 9>.git/cloud-agent-checkpoint.lock
      flock -x 9

      if git show-ref --verify --quiet "$EXPORT_REF"; then
        candidate=$(git rev-parse --verify "$EXPORT_REF^{commit}")
      else
        git merge-base --is-ancestor "$BASE_SHA" HEAD
        git add --all

        if git diff --cached --quiet --; then
          :
        else
          diff_status=$?
          test "$diff_status" -eq 1 || exit "$diff_status"
          git -c core.hooksPath=/dev/null -c commit.gpgSign=false \\
            -c user.name="Cloud Agent" -c user.email="agent@cloud-agent.invalid" \\
            commit --quiet --message "Save workspace checkpoint"
        fi

        candidate=$(git rev-parse --verify HEAD)
        if [ "$candidate" = "$BASE_SHA" ]; then
          printf "%s\\n" "UNCHANGED"
          exit 0
        fi

        git update-ref --no-deref "$EXPORT_REF" "$candidate" ""
      fi

      git merge-base --is-ancestor "$BASE_SHA" "$candidate"
      git bundle create --quiet "$BUNDLE" "$EXPORT_REF" "^$BASE_SHA"
      printf "%s\\n" "$candidate"
    `, {
      cwd: session.workingDirectory,
      timeoutMs: 120_000,
      envs: {
        BASE_SHA: baseSha,
        EXPORT_REF: exportRef,
        BUNDLE: remoteBundle,
        RESTORE_MARKER: `${sandboxSessionId}:${baseSha}`,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_TERMINAL_PROMPT: "0",
      },
    });

    const candidateSha = result.stdout.trim();
    if (candidateSha === "UNCHANGED") {
      return { saved: false as const, reason: "NO_CHANGES" as const };
    }

    if (!commitShaSchema.safeParse(candidateSha).success || candidateSha === baseSha) {
      throw new ApiError(409, "Sandbox returned an invalid checkpoint commit");
    }

    const signal = AbortSignal.timeout(120_000);
    const stream = await sandbox.files.read(remoteBundle, { format: "stream", signal });
    let bytes = 0;

    const sizeLimit = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.length;
        if (bytes > MAX_BUNDLE_BYTES) {
          callback(new ApiError(413, "Checkpoint bundle exceeds 100 MiB"));
          return;
        }
        callback(null, chunk);
      },
    });

    await pipeline(
      stream,
      sizeLimit,
      createWriteStream(bundlePath, { flags: "wx", mode: 0o600 }),
      { signal },
    );

    // import into a temporary ref before publishing the checkpoint.
    await runGit(
      "git",
      [
        gitDir, "-c", "fetch.fsckObjects=true", "fetch", "--quiet", "--no-tags",
        "--no-recurse-submodules", "--no-write-fetch-head", "--no-auto-maintenance",
        "--", bundlePath, `${exportRef}:${stagingRef}`,
      ],
      gitOptions,
    );

    const imported = await runGit(
      "git",
      [gitDir, "rev-parse", "--verify", `${stagingRef}^{commit}`],
      gitOptions,
    );
    if (imported.stdout.trim() !== candidateSha) {
      throw new ApiError(409, "Imported checkpoint does not match the sandbox commit");
    }

    await runGit(
      "git",
      [gitDir, "merge-base", "--is-ancestor", baseSha, candidateSha],
      gitOptions,
    );

    await checkSession(candidateSha);
  } finally {
    try {
      await runGit(
        "git",
        [gitDir, "update-ref", "--no-deref", "-d", stagingRef],
        shortGitOptions,
      );
    } finally {
      await rm(tempDir, { recursive: true, force: true });
      await sandbox.files.remove(remoteBundle).catch(() => undefined);
    }
  }

  return save();
}