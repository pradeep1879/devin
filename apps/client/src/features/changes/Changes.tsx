import { useMemo, useState } from "react";
import {
  GitPullRequest,
  ExternalLink,
  ChevronRight,
  FileCode2,
  FilePlus,
  FileMinus,
  RefreshCw,
  GitCommitHorizontal,
  FileCheck2,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, Failure, Loading, Spinner } from "@/components/ui";
import type { Conversation } from "../conversations/api";
import type { Project } from "../projects/services/projects-api";
import { useChanges } from "./useChanges";
import { feedback, type Diff } from "./service";
import { splitPatch, patchRows } from "./patch";

function CodeDiff({ text }: { text: string }) {
  const [limit, setLimit] = useState(400);
  const { rows, hasMore } = useMemo(
    () => patchRows(text, limit),
    [text, limit],
  );
  return (
    <>
      <pre className="patch" tabIndex={0}>
        {rows.map(({ line, old, current, kind }, i) => (
          <span className={kind} key={i}>
            <i>{old}</i>
            <i>{current}</i>
            {line}
            {"\n"}
          </span>
        ))}
      </pre>
      {hasMore && (
        <button className="quiet full" onClick={() => setLimit(limit + 400)}>
          Show more lines
        </button>
      )}
    </>
  );
}
function FilePatch({
  file: f,
  text,
  first,
}: {
  file: Diff["files"][number];
  text?: string;
  first: boolean;
}) {
  const [open, setOpen] = useState(first);
  const Icon =
    f.status === "ADDED"
      ? FilePlus
      : f.status === "DELETED"
        ? FileMinus
        : FileCode2;
  return (
    <div className="file">
      <button
        className="row file-title"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight />
        <Icon aria-label={f.status} />
        <code className="grow cut" title={f.path}>
          {f.path}
        </code>
        {f.additions === null ? (
          <small>Binary</small>
        ) : (
          <>
            <code className="mint">+{f.additions}</code>
            <code className="red">−{f.deletions}</code>
          </>
        )}
      </button>
      {open &&
        (f.additions === null ? (
          <p className="note">Binary file. No text preview available.</p>
        ) : text ? (
          <CodeDiff text={text} />
        ) : (
          <p className="note">
            No individual patch available. Check the full diff below.
          </p>
        ))}
    </div>
  );
}
function Patch({ data: d }: { data: Diff }) {
  const chunks = useMemo(
    () =>
      splitPatch(
        d.diff,
        d.files.map((f) => f.path),
      ),
    [d],
  );
  if (!d.filesChanged)
    return (
      <div className="empty">
        <FileCheck2 />
        <h3>No saved changes</h3>
        <p>Changes will appear here once the agent saves its work.</p>
      </div>
    );
  return (
    <>
      <div className="row stats">
        <strong>
          {d.filesChanged} {d.filesChanged === 1 ? "file" : "files"}
        </strong>
        <code className="mint">+{d.additions}</code>
        <code className="red">−{d.deletions}</code>
        <code className="push cut">
          {d.baseCommit?.slice(0, 7)} → {d.currentCommit?.slice(0, 7)}
        </code>
      </div>
      {d.files.map((file, i) => (
        <FilePatch
          key={file.path}
          first={i === 0}
          file={file}
          text={chunks.get(file.path)}
        />
      ))}
      {d.diff &&
        d.files.some((f) => f.additions !== null && !chunks.has(f.path)) && (
          <details className="file">
            <summary>Full diff</summary>
            <CodeDiff text={d.diff} />
          </details>
        )}
    </>
  );
}
export function Changes({
  conversation: c,
  project,
  blocked,
}: {
  conversation: Conversation;
  project: Project;
  blocked: boolean;
}) {
  const { changes, access, reason, pr } = useChanges(c, project, blocked);
  const [confirm, setConfirm] = useState(false);
  const url = pr.data?.prUrl ?? c.prUrl;
  const label = url ? "Update pull request" : "Create pull request";
  const canPublish =
    project.source === "GITHUB" && (!pr.data || pr.data.status === "OPEN");
  function submit() {
    if (reason || pr.isPending) return;
    pr.mutate(undefined, {
      onSuccess: (result) => {
        setConfirm(false);
        if (result.status === "OPEN") toast.success(feedback(result));
        else toast.info(feedback(result));
      },
    });
  }
  return (
    <>
      <div className="review">
        <div className="row checkpoint">
          <GitCommitHorizontal />
          {c.activeRunId ? "Last saved version" : "Saved changes"}
          <button
            className="icon push"
            aria-label="Refresh diff"
            title="Refresh diff"
            disabled={changes.isFetching}
            onClick={() => changes.refetch()}
          >
            <RefreshCw className={changes.isFetching ? "spin" : ""} />
          </button>
        </div>
        {changes.isPending && <Loading />}
        <Failure error={changes.error} retry={() => changes.refetch()} />
        {changes.data && (
          <Patch data={changes.data} key={changes.data.currentCommit} />
        )}
      </div>
      <div className="publish stack">
        {url?.startsWith("https://github.com/") && (
          <a className="row" href={url} target="_blank" rel="noreferrer">
            <GitPullRequest />
            Pull request #{pr.data?.prNumber ?? c.prNumber}
            <ExternalLink />
          </a>
        )}
        {pr.data && <p role="status">{feedback(pr.data)}</p>}
        {!confirm && <Failure error={pr.error} />}
        <Failure error={access.error} retry={() => access.refetch()} />
        {reason && (!pr.data || canPublish) && <small>{reason}</small>}
        {canPublish && (
          <button
            className="btn primary full"
            disabled={!!reason || pr.isPending}
            onClick={() => {
              pr.reset();
              setConfirm(true);
            }}
          >
            <GitPullRequest />
            {label}
          </button>
        )}
      </div>
      {confirm && (
        <Dialog
          title={label}
          close={() => setConfirm(false)}
          busy={pr.isPending}
        >
          <div className="stack">
            <p>
              Publish the saved changes from “{c.title}” to GitHub for review
              against{" "}
              <code>{project.githubBranch || "the default branch"}</code>?
            </p>
            <Failure error={pr.error} />
            {!pr.isPending && reason && <small>{reason}</small>}
            <div className="row">
              <button
                className="btn push"
                disabled={pr.isPending}
                onClick={() => setConfirm(false)}
              >
                Cancel
              </button>
              <button
                className="btn primary"
                disabled={!!reason || pr.isPending}
                onClick={submit}
              >
                {pr.isPending ? <Spinner /> : <GitPullRequest />}
                {pr.isPending ? "Publishing…" : label}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
