import type { WorkspaceStart } from "./execution-contracts.ts";

export function resolveExecutionStartRevision(workspace: {
  id: string;
  baseCommitSha: string | null;
  currentRevisionId: string | null;
  currentRevision: {
    workspaceId: string;
    commitSha: string | null;
  } | null;
}): WorkspaceStart {
  if (workspace.currentRevisionId !== null) {
    const revision = workspace.currentRevision;

    // a follow-up should start from the last saved draft.
    if (
      !revision ||
      revision.workspaceId !== workspace.id ||
      !revision.commitSha
    ) {
      throw new Error("The saved workspace revision has no usable Git commit");
    }

    return {
      commitSha: revision.commitSha,
      revisionId: workspace.currentRevisionId,
    };
  }

  // the first run starts from the commit pinned when the chat was created.
  if (!workspace.baseCommitSha) {
    throw new Error("The conversation workspace has no starting Git commit");
  }

  return {
    commitSha: workspace.baseCommitSha,
    revisionId: null,
  };
}
