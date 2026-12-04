import { isAbsolute, join } from "node:path";
import z from "zod";

import { prisma } from "../../infra/database/client.ts";
import { runGit } from "../../infra/git/project-git.repository.ts";
import { ApiError } from "../../shared/errors/application-error.ts";
import { renewExecutionLeaseSchema } from "../agent-run/execution.validation.ts";
import { resolveExecutionStartRevision } from "../runs/run.policy.ts";

const saveWorkspaceCheckpointSchema = renewExecutionLeaseSchema.extend({
  checkpointId: z.string().uuid(),
  workspaceLeaseToken: renewExecutionLeaseSchema.shape.leaseToken,
  expectedRevisionId: z.string().uuid().nullable(),
  expectedCommitSha: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/),
});

export async function saveWorkspaceCheckpoint(
  input: z.input<typeof saveWorkspaceCheckpointSchema>,
) {
  const parsed = saveWorkspaceCheckpointSchema.safeParse(input);

  if (!parsed.success) {
    throw new ApiError(
      400,
      parsed.error.issues[0]?.message ?? "Invalid workspace checkpoint",
    );
  }

  const {
    executionId,
    workerId,
    leaseToken,
    checkpointId,
    workspaceLeaseToken,
    expectedRevisionId,
    expectedCommitSha,
  } = parsed.data;

  // get the project and workspace from the claim.
  const execution = await prisma.agentExecution.findFirst({
    where: { id: executionId, workerId, leaseToken },
    select: { workspaceId: true, run: { select: { projectId: true } } },
  });

  if (!execution?.workspaceId) {
    throw new ApiError(409, "Execution claim has no workspace");
  }

  const workspaceId = execution.workspaceId;
  const storageDir = process.env.PROJECT_GIT_STORAGE_DIR?.trim();

  if (!storageDir || !isAbsolute(storageDir)) {
    throw new ApiError(503, "PROJECT_GIT_STORAGE_DIR must be an absolute path");
  }

  const gitDir = `--git-dir=${join(storageDir, `${execution.run.projectId}.git`)}`;
  const checkpointRef = `refs/cloud-agent/checkpoints/${workspaceId}/${checkpointId}`;
  const gitOptions = { encoding: "utf8" as const, timeout: 10_000 };

  // read the saved commit from our repo so it can outlive the sandbox.
  const { stdout } = await runGit(
    "git",
    [gitDir, "rev-parse", "--verify", `${checkpointRef}^{commit}`],
    gitOptions,
  );
  const commitSha = stdout.trim();

  if (commitSha === expectedCommitSha) {
    throw new ApiError(409, "The checkpoint has no new commit");
  }

  try {
    // keep the edits that were already in the draft.
    await runGit(
      "git",
      [gitDir, "merge-base", "--is-ancestor", expectedCommitSha, commitSha],
      gitOptions,
    );
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === 1) {
      throw new ApiError(409, "Checkpoint does not build on the expected commit");
    }

    throw error;
  }

  return prisma.$transaction(async (tx) => {
    // lock both records before checking if the worker can still save.
    await tx.$queryRaw`
      SELECT "id" FROM "AgentExecution" WHERE "id" = ${executionId} FOR UPDATE
    `;
    await tx.$queryRaw`
      SELECT "id" FROM "Workspace" WHERE "id" = ${workspaceId} FOR UPDATE
    `;

    const existing = await tx.workspaceRevision.findUnique({
      where: { id: checkpointId },
    });

    // a retry gets the same receipt without moving the draft back.
    if (existing) {
      if (
        existing.workspaceId !== workspaceId ||
        existing.createdByExecutionId !== executionId ||
        existing.parentRevisionId !== expectedRevisionId ||
        existing.commitSha !== commitSha
      ) {
        throw new ApiError(409, "Checkpoint ID was already used for another save");
      }

      return { revisionId: existing.id, commitSha, replayed: true };
    }

    const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`
      SELECT statement_timestamp() AT TIME ZONE 'UTC' AS "now"
    `;

    if (!clock) {
      throw new Error("Could not read the database clock");
    }

    const workspace = await tx.workspace.findFirst({
      where: {
        id: workspaceId,
        activeWriterExecutionId: executionId,
        writeLeaseToken: workspaceLeaseToken,
        writeLeaseExpiresAt: { gt: clock.now },
        executions: {
          some: {
            id: executionId,
            workerId,
            leaseToken,
            status: "RUNNING",
            leaseExpiresAt: { gt: clock.now },
          },
        },
      },
      select: {
        id: true,
        baseCommitSha: true,
        currentRevisionId: true,
        currentRevision: {
          select: { workspaceId: true, commitSha: true },
        },
      },
    });

    if (!workspace) {
      throw new ApiError(409, "The worker no longer holds the workspace lease");
    }

    const current = resolveExecutionStartRevision(workspace);

    // stop if another save already moved the draft.
    if (
      current.revisionId !== expectedRevisionId ||
      current.commitSha !== expectedCommitSha
    ) {
      throw new ApiError(409, "The workspace changed before this checkpoint was saved");
    }

    const revision = await tx.workspaceRevision.create({
      data: {
        id: checkpointId,
        workspaceId,
        parentRevisionId: expectedRevisionId,
        createdByExecutionId: executionId,
        commitSha,
      },
      select: { id: true },
    });

    // save the revision and move the draft in the same transaction.
    await tx.workspace.update({
      where: { id: workspaceId },
      data: { currentRevisionId: revision.id },
    });

    return { revisionId: revision.id, commitSha, replayed: false };
  });
}