import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, posix } from "node:path";
import { Sandbox } from "e2b";

import { env } from "../../config/env.ts";
import { prisma } from "../../infra/database/client.ts";
import { runGit } from "../../infra/git/project-git.repository.ts";
import { ApiError } from "../../shared/errors/application-error.ts";
import { renewExecutionLeaseSchema } from "../agent-run/execution.validation.ts";
import { prepareExecutionSandbox } from "./sandbox-preparation.service.ts";

export async function restoreWorkspaceIntoSandbox(
  input: Parameters<typeof prepareExecutionSandbox>[0],
) {
  const storageDir = env.projectGitStorageDir?.trim();

  if (!storageDir || !isAbsolute(storageDir)) {
    throw new ApiError(503, "PROJECT_GIT_STORAGE_DIR must be an absolute path");
  }

  const prepared = await prepareExecutionSandbox(input);
  const { sandboxSessionId, providerSandboxId, projectId, workspaceId, workingDirectory } = prepared;
  const { commitSha, revisionId } = prepared.workspaceStart;

  const ready = {
    ...prepared,
    status: "RUNNING" as const,
    restoredRevisionId: revisionId,
  };

  // a retry after restore should leave the working tree alone.
  if (prepared.status === "RUNNING") {
    return ready;
  }

  if(!posix.isAbsolute(workingDirectory) || workingDirectory === "/" || posix.resolve(workingDirectory) !== workingDirectory){
    throw new ApiError(409, "Invalid sandbox working directory");
  }

  const { conversationId } = await prisma.workspace.findUniqueOrThrow({
    where: { id: workspaceId },
    select: { conversationId: true },
  });

  const { executionId, workerId, leaseToken } = renewExecutionLeaseSchema.parse(input);
  const writeLeaseToken = renewExecutionLeaseSchema.shape.leaseToken.parse(
    input.workspaceLeaseToken,
  );

  const attemptId = randomUUID();
  const transferRef = `refs/cloud-agent/restore/${attemptId}`;
  const remoteBundle = `/tmp/cloud-agent-${attemptId}.bundle`;
  const gitDir = `--git-dir=${join(storageDir, `${projectId}.git`)}`;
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

  const e2bOptions = { apiKey: env.e2bApiKey, requestTimeoutMs: 30_000 };
  const info = await Sandbox.getInfo(providerSandboxId, e2bOptions);

  if(info.state !== "running" || info.metadata.sandboxSessionId !== sandboxSessionId){
    throw new ApiError(409, "Sandbox session does not match the reservation");
  }

  const sandbox = await Sandbox.connect(providerSandboxId, e2bOptions);
  const tempDir = await mkdtemp(join(tmpdir(), "cloud-agent-restore-"));
  const bundlePath = join(tempDir, "workspace.bundle");

  try {
    // give git bundle a temporary ref that points to the exact commit.
    await runGit(
      "git",
      [gitDir, "update-ref", "--no-deref", transferRef, commitSha, ""],
      gitOptions,
    );

    try {
      await runGit("git", [gitDir, "bundle", "create", bundlePath, transferRef], gitOptions);
    } finally {
      await runGit(
        "git",
        [gitDir, "update-ref", "--no-deref", "-d", transferRef, commitSha],
        gitOptions,
      );
    }

    const bundle = createReadStream(bundlePath);

    try {
      await sandbox.files.write(remoteBundle, bundle, { requestTimeoutMs: 120_000 });

      // finish the checkout in staging before putting it in the workspace.
      const result = await sandbox.commands.run(`
        set -eu
        test ! -L "$WORKSPACE_DIR"
        marker="$WORKSPACE_DIR/.git/cloud-agent-restore"

        if [ ! -f "$marker" ]; then
          stage=$(mktemp -d "$WORKSPACE_DIR.restore.XXXXXX")
          trap 'rm -rf -- "$stage"' EXIT

          git init --quiet --template= --object-format="$OBJECT_FORMAT" "$stage/checkout"
          git -C "$stage/checkout" fetch --quiet --no-tags --no-recurse-submodules -- "$BUNDLE" "$TRANSFER_REF"
          git -C "$stage/checkout" checkout --quiet -b "$WORKSPACE_BRANCH" "$EXPECTED_COMMIT"
          test "$(git -C "$stage/checkout" rev-parse --verify HEAD)" = "$EXPECTED_COMMIT"

          printf '%s\\n' "$RESTORE_MARKER" > "$stage/checkout/.git/cloud-agent-restore"
          rmdir -- "$WORKSPACE_DIR" 2>/dev/null || true
          mv -nT -- "$stage/checkout" "$WORKSPACE_DIR"
        fi

        test "$(cat -- "$marker")" = "$RESTORE_MARKER"
        git -C "$WORKSPACE_DIR" rev-parse --verify HEAD
      `, {
        timeoutMs: 120_000,
        envs: {
          WORKSPACE_DIR: workingDirectory,
          WORKSPACE_BRANCH: `conversations/${conversationId}`,
          BUNDLE: remoteBundle,
          TRANSFER_REF: transferRef,
          EXPECTED_COMMIT: commitSha,
          RESTORE_MARKER: `${sandboxSessionId}:${commitSha}`,
          OBJECT_FORMAT: commitSha.length === 64 ? "sha256" : "sha1",
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_TERMINAL_PROMPT: "0",
        },
      });

      if (result.stdout.trim() !== commitSha) {
        throw new ApiError(409, "Sandbox checkout does not match the pinned commit");
      }
    } finally {
      bundle.destroy();
      await sandbox.files.remove(remoteBundle).catch(() => undefined);
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }

  await prisma.$transaction(async (tx) => {
    // check that both leases survived the file transfer.
    await tx.$queryRaw`
      SELECT "id" FROM "AgentExecution" WHERE "id" = ${executionId} FOR UPDATE
    `;
    await tx.$queryRaw`
      SELECT "id" FROM "Workspace" WHERE "id" = ${workspaceId} FOR UPDATE
    `;
    const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`
      SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
    `;

    if (!clock) {
      throw new Error("Could not read the database clock");
    }

    const now = clock.now;
    const session = await tx.sandboxSession.findFirst({
      where: {
        id: sandboxSessionId,
        providerId: "E2B",
        providerSandboxId,
        workspaceId,
        OR: [
          { status: "CREATING" },
          { status: "RUNNING", restoredRevisionId: revisionId },
        ],
        workspace: {
          activeWriterExecutionId: executionId,
          writeLeaseToken,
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
      },
      select: { id: true, status: true },
    });

    if (!session || info.endAt <= now) {
      throw new ApiError(409, "Sandbox or lease expired during restore");
    }

    if (session.status === "CREATING") {
      await tx.sandboxSession.update({
        where: { id: session.id, status: "CREATING" },
        data: {
          status: "RUNNING",
          restoredRevisionId: revisionId,
          lastActivityAt: now,
          expiresAt: info.endAt,
        },
      });
    }
  });

  return ready;
}