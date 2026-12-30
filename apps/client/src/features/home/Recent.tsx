import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  GitPullRequest,
  History,
  MessageSquare,
  Search,
} from "lucide-react";
import { useWorkspace } from "@/layouts/context";
import { date, Failure, Loading, Spinner } from "@/components/ui";
export function Recent() {
  const { threads, search } = useWorkspace();
  const recent = (threads.data ?? [])
    .slice()
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, 6);
  return (
    <div className="recent">
      <div className="row">
        <h2>Recent conversations</h2>
        {!!recent.length && (
          <button className="quiet push small" onClick={search}>
            <Search />
            Find conversation
          </button>
        )}
      </div>
      {threads.isPending && <Loading rows={3} />}
      <Failure error={threads.error} retry={() => threads.refetch()} />
      {threads.data?.length === 0 && (
        <div className="note row">
          <History />
          Send your first message above to start a conversation.
        </div>
      )}
      {recent.map((c) => (
        <Link
          key={c.id}
          to={"/conversations/" + c.id}
          className="row recent-row"
        >
          {c.activeRunId ? <Spinner /> : <MessageSquare />}
          <span className="grow cut" title={c.title}>
            {c.title}
          </span>
          {c.prNumber && (
            <small className="row pr-tag">
              <GitPullRequest size={13} />#{c.prNumber}
            </small>
          )}
          <time
            dateTime={c.updatedAt}
            title={new Date(c.updatedAt).toLocaleString()}
          >
            {date(c.updatedAt)}
          </time>
          <ArrowUpRight />
        </Link>
      ))}
    </div>
  );
}
