import { Link } from "react-router-dom";
import { Plus, MessageSquare, ArrowLeft } from "lucide-react";
import { Failure, Loading } from "@/components/ui";
import { useProjects } from "@/features/projects/hooks/use-projects";
import { useConversations } from "@/features/conversations/hooks";
import type { Conversation } from "@/features/conversations/api";
import { useState } from "react";
import { TitleDialog } from "@/features/conversations/TitleDialog";

export function Sidebar({ c }: { c: Conversation }) {
  const projects = useProjects();
  const [project, setProject] = useState(c.projectId);
  const [create, setCreate] = useState(false);
  const threads = useConversations(project);
  return (
    <nav className="stack">
      <Link className="row" to={"/?project=" + project}>
        <ArrowLeft />
        All projects
      </Link>
      <Failure error={projects.error} retry={() => projects.refetch()} />
      <select
        aria-label="Project"
        value={project}
        onChange={(e) => setProject(e.target.value)}
      >
        {projects.data?.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <button onClick={() => setCreate(true)}>
        <Plus />
        New conversation
      </button>
      <div>
        {threads.isPending && <Loading />}
        <Failure error={threads.error} retry={() => threads.refetch()} />
        {threads.data?.length === 0 && <p>No conversations yet.</p>}
        {threads.data?.map((t) => (
          <Link
            className="choice"
            key={t.id}
            to={"/conversations/" + t.id}
            aria-current={t.id === c.id ? "page" : undefined}
          >
            <MessageSquare />
            <span className="truncate">{t.title}</span>
          </Link>
        ))}
      </div>
      {create && (
        <TitleDialog project={project} close={() => setCreate(false)} />
      )}
    </nav>
  );
}
