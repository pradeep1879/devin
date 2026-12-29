import { useState } from "react";
import { GitPullRequest, ExternalLink } from "lucide-react";
import { Failure, Loading } from "@/components/ui";
import type { Conversation } from "../conversations/api";
import type { Project } from "../projects/services/projects-api";
import { useChanges } from "./useChanges";
import { feedback, type Diff } from "./service";

function Patch({ data }: { data: Diff }) {
  const [limit, setLimit] = useState(1000);
  const lines = data.diff.split("\n", limit + 1);
  return (
    <>
      <div className="row flex-wrap">
        <code>
          {data.baseCommit.slice(0, 8)} → {data.currentCommit.slice(0, 8)}
        </code>
        {data.filesChanged} files{" "}
        <code className="mint">+{data.additions}</code>
        <code className="red">−{data.deletions}</code>
      </div>
      {!data.filesChanged && (
        <p className="empty">No changes at this checkpoint.</p>
      )}
      {data.files.map((f) => (
        <div className="row item" key={f.path}>
          <small>{f.status}</small>
          <code className="grow">{f.path}</code>
          {f.additions === null ? (
            <small>Binary</small>
          ) : (
            <>
              <code className="mint">+{f.additions}</code>
              <code className="red">−{f.deletions}</code>
            </>
          )}
        </div>
      ))}
      {data.diff && (
        <pre className="patch" tabIndex={0}>
          {lines.slice(0, limit).map((line, i) => (
            <span
              key={i}
              className={
                line.startsWith("@@")
                  ? "hunk"
                  : line.startsWith("+")
                    ? "added"
                    : line.startsWith("-")
                      ? "removed"
                      : ""
              }
            >
              {line}
              {"\n"}
            </span>
          ))}
        </pre>
      )}
      {lines.length > limit && (
        <button onClick={() => setLimit(limit + 1000)}>Show more lines</button>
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
  const url = pr.data?.prUrl ?? c.prUrl;
  return (
    <div className="review stack">
      <div className="row flex-wrap">
        {url?.startsWith("https://github.com/") && (
          <a className="row" href={url} target="_blank" rel="noreferrer">
            PR #{pr.data?.prNumber ?? c.prNumber}
            <ExternalLink />
          </a>
        )}
        {project.source === "GITHUB" &&
          (!pr.data || pr.data.status === "OPEN") && (
            <button
              className="primary"
              disabled={!!reason || pr.isPending}
              onClick={() => pr.mutate()}
            >
              <GitPullRequest />
              {pr.isPending ? "Publishing…" : url ? "Update PR" : "Create PR"}
            </button>
          )}
      </div>
      {reason && <small>{reason}</small>}
      {pr.data && <p role="status">{feedback(pr.data)}</p>}
      <Failure error={pr.error} />
      <Failure error={access.error} retry={() => access.refetch()} />
      <h2>{c.activeRunId ? "Last saved version" : "Saved changes"}</h2>
      {changes.isPending && <Loading />}
      <Failure error={changes.error} retry={() => changes.refetch()} />
      {changes.data && <Patch data={changes.data} />}
    </div>
  );
}
