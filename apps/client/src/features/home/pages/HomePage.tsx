import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Folder,
  FolderGit2,
  FolderPlus,
  Search,
  ChevronRight,
  Plus,
} from "lucide-react";
import { Brand, Failure, Loading } from "@/components/ui";
import { GitHubIcon } from "@/components/ui/GitHubIcon";
import { useProjects } from "../../projects/hooks/use-projects";
import { CreateProjectDialog } from "../../projects/components/CreateProjectDialog";
import { Account } from "../Account";
import { Recent } from "../Recent";

export function HomePage({ name, email }: { name: string; email: string }) {
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<"account" | "github" | "empty" | null>(
    params.get("setup") === "complete" ? "github" : null,
  );
  const [search, setSearch] = useState("");
  const projects = useProjects();
  const current =
    projects.data?.find((p) => p.id === params.get("project")) ??
    projects.data?.[0];
  const filtered = projects.data?.filter((p) =>
    p.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  function close() {
    setDialog(null);
    if (params.has("setup")) setParams({}, { replace: true });
  }
  const actions = (
    <div className="row actions">
      <button onClick={() => setDialog("empty")}>
        <Plus />
        Create empty project
      </button>
      <button
        className={current ? "" : "primary"}
        onClick={() => setDialog("github")}
      >
        <GitHubIcon />
        Import from GitHub
      </button>
    </div>
  );
  return (
    <>
      <header className="bar">
        <div className="row wrap">
          <Brand />
          <div className="grow" />
          {current && actions}
          <button
            className="avatar"
            aria-label="Account"
            title={email}
            onClick={() => setDialog("account")}
          >
            {(name || email).slice(0, 2).toUpperCase()}
          </button>
        </div>
      </header>
      {projects.error && (
        <Failure error={projects.error} retry={() => projects.refetch()} />
      )}
      {projects.isPending ? (
        <div className="wrap home">
          <Loading rows={5} />
          <Loading rows={4} />
        </div>
      ) : current ? (
        <div className="wrap home">
          <aside>
            <h2>Projects</h2>
            <label className="search">
              <Search />
              <input
                type="search"
                aria-label="Find a project"
                placeholder="Find a project…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <div className="project-list">
              {filtered?.map((p) => (
                <button
                  key={p.id}
                  className="choice"
                  aria-pressed={p.id === current.id}
                  onClick={() => setParams({ project: p.id })}
                >
                  {p.source === "GITHUB" ? <FolderGit2 /> : <Folder />}
                  <span className="grow truncate text-left" title={p.name}>
                    {p.name}
                  </span>
                  {p.id === current.id && <ChevronRight />}
                </button>
              ))}
              {filtered?.length === 0 && <p>No matching projects.</p>}
            </div>
          </aside>
          <Recent key={current.id} project={current} />
        </div>
      ) : (
        !projects.error && (
          <section className="empty first">
            <FolderPlus />
            <h1>Create your first project</h1>
            <p>
              Import an existing repository or start from an empty Git project.
            </p>
            {actions}
          </section>
        )
      )}
      {dialog === "account" ? (
        <Account email={email} close={close} />
      ) : (
        dialog && (
          <CreateProjectDialog github={dialog === "github"} close={close} />
        )
      )}
    </>
  );
}
