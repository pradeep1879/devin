import { Link } from "react-router-dom";
import { useState } from "react";
import {
  MessageSquare,
  ArrowUpRight,
  GitBranch,
  Plus,
  MessagesSquare,
} from "lucide-react";
import { Failure, Loading, date } from "@/components/ui";
import { useConversations } from "../conversations/hooks";
import { TitleDialog } from "../conversations/TitleDialog";
import type { Project } from "../projects/services/projects-api";

export function Recent({ project }: { project: Project }) {
  const [open, setOpen] = useState(false);
  const threads = useConversations(project.id);
  return (
    <section className="recent">
      <div className="row justify-between flex-wrap gap-y-4">
        <div className="min-w-0">
          <h1>{project.name}</h1>
          <small className="row mt-2">
            {project.githubBranch ? (
              <>
                <GitBranch />
                <code>{project.githubBranch}</code>
              </>
            ) : (
              "Git project"
            )}
            {project.currentCommit && (
              <>
                {" "}
                · <code>{project.currentCommit.slice(0, 8)}</code>
              </>
            )}
          </small>
        </div>
        <button className="primary" onClick={() => setOpen(true)}>
          <Plus />
          New conversation
        </button>
      </div>
      <h3>Recent conversations</h3>
      {threads.isPending && <Loading />}
      <Failure error={threads.error} retry={() => threads.refetch()} />
      {threads.data?.map((c) => (
        <Link className="row item" key={c.id} to={"/conversations/" + c.id}>
          <MessageSquare />
          <span className="grow">{c.title}</span>
          {c.activeRunId && <small className="mint">Active</small>}
          <small>{date(c.updatedAt)}</small>
          <ArrowUpRight />
        </Link>
      ))}
      {threads.data?.length === 0 && (
        <div className="empty">
          <MessagesSquare />
          <h2>No conversations yet</h2>
          <p>Start a conversation to work on this project.</p>
        </div>
      )}
      {open && (
        <TitleDialog project={project.id} close={() => setOpen(false)} />
      )}
    </section>
  );
}
