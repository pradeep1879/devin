import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Box,
  ChevronsUpDown,
  Command,
  FolderGit2,
  Keyboard,
  MessageSquare,
  PanelLeftClose,
  Plus,
  Search,
  SquarePen,
} from "lucide-react";
import { Brand, Dialog, Loading, Spinner, Failure } from "@/components/ui";
import { GitHubIcon } from "@/components/ui/GitHubIcon";
import type { Project } from "@/features/projects/services/projects-api";
import { useWorkspace } from "./context";

export function ProjectIcon({ project: p }: { project: Project }) {
  const tone =
    Array.from(p.name).reduce((total, c) => total + c.charCodeAt(0), 0) % 5;
  return (
    <span className={"project-icon tone" + tone}>
      {p.source === "GITHUB" ? <FolderGit2 /> : <Box />}
    </span>
  );
}
export function Sidebar({ close }: { close: () => void }) {
  const {
    project,
    projects,
    threads,
    conversation,
    loading,
    toggleNav,
    account,
    choose,
    search,
    shortcuts,
    openProject,
    newChat,
    name,
    email,
  } = useWorkspace();
  const display = name || email;
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
  return (
    <div className="navbody">
      <div className="row rail-top">
        <div onClick={close}>
          <Brand />
        </div>
        <button
          onClick={toggleNav}
          className="icon push"
          title="Hide sidebar"
          aria-label="Hide sidebar"
        >
          <PanelLeftClose />
        </button>
      </div>
      <nav className="rail-links" aria-label="Workspace">
        <button className="nav-item newchat" onClick={newChat}>
          <SquarePen />
          {project ? "New conversation" : "New project"}
          {project && <kbd>{mod === "⌘" ? "⇧⌘O" : "Ctrl+⇧O"}</kbd>}
        </button>
        <button className="nav-item" onClick={search}>
          <Search />
          Search<kbd>{mod}K</kbd>
        </button>
      </nav>
      <div className="rail-scroll">
        <section>
          <h3 className="row">
            Projects
            <button
              onClick={() => openProject()}
              className="icon push"
              title="New project"
              aria-label="New project"
            >
              <Plus />
            </button>
          </h3>
          {loading ? (
            <Loading kind="nav" />
          ) : (
            <div className="project-items">
              {projects.map((p) => (
                <button
                  className="nav-item"
                  key={p.id}
                  aria-current={p.id === project?.id ? "true" : undefined}
                  title={p.name}
                  onClick={() => choose(p.id)}
                >
                  <ProjectIcon project={p} />
                  <span className="cut">{p.name}</span>
                </button>
              ))}
              {projects.length === 0 && (
                <p className="nav-note">Your projects will appear here.</p>
              )}
            </div>
          )}
        </section>
        {project && (
          <section>
            <h3 className="row">
              Conversations
              <button
                className="icon push"
                onClick={newChat}
                title="Start a conversation"
                aria-label="Start a conversation"
              >
                <Plus />
              </button>
            </h3>
            {threads.isPending && <Loading kind="nav" />}
            <Failure error={threads.error} retry={() => threads.refetch()} />
            {threads.data?.map((t) => (
              <Link
                onClick={close}
                className="nav-item thread"
                title={t.title}
                key={t.id}
                aria-current={t.id === conversation?.id ? "page" : undefined}
                to={"/conversations/" + t.id}
              >
                {t.activeRunId ? <Spinner size={15} /> : <MessageSquare />}
                <span className="cut">{t.title}</span>
              </Link>
            ))}
            {threads.data?.length === 0 && (
              <p className="nav-note">No conversations yet</p>
            )}
          </section>
        )}
      </div>
      <div className="rail-bottom">
        <button className="nav-item" onClick={() => openProject("github")}>
          <GitHubIcon />
          GitHub repositories
        </button>
        <button className="nav-item" onClick={shortcuts}>
          <Keyboard />
          Keyboard shortcuts
        </button>
        <button
          className="nav-item user"
          aria-label="Account"
          onClick={account}
        >
          <span className="avatar">{display.slice(0, 1)}</span>
          <span className="grow cut">
            <strong className="cut">{display}</strong>
            <small className="cut">{email}</small>
          </span>
          <ChevronsUpDown />
        </button>
      </div>
    </div>
  );
}

export function SearchDialog({ close }: { close: () => void }) {
  const { projects, threads, project, choose } = useWorkspace();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const matches = [
    ...projects.map((p) => ({
      name: p.name,
      kind: "Project",
      icon: <ProjectIcon project={p} />,
      open: () => choose(p.id),
    })),
    ...(threads.data ?? []).map((t) => ({
      name: t.title,
      kind: project?.name,
      icon: <MessageSquare />,
      open: () => {
        close();
        navigate("/conversations/" + t.id);
      },
    })),
  ].filter((item) =>
    item.name.toLowerCase().includes(query.toLowerCase().trim()),
  );
  return (
    <Dialog title="Search workspace" close={close}>
      <label className="input-group">
        <Search />
        <input
          type="search"
          aria-label="Search workspace"
          placeholder="Projects and conversations in this project"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setCursor(0);
          }}
          onKeyDown={(e) => {
            if (!matches.length) return;
            if (e.key === "Enter") {
              e.preventDefault();
              matches[cursor]?.open();
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const i =
                (cursor + (e.key === "ArrowUp" ? -1 : 1) + matches.length) %
                matches.length;
              setCursor(i);
              document
                .getElementById("match" + i)
                ?.scrollIntoView({ block: "nearest" });
            }
          }}
        />
        <Command size={14} />
      </label>
      <div className="matches">
        {matches.map((item, i) => (
          <button
            className="nav-item"
            id={"match" + i}
            key={i}
            aria-current={cursor === i}
            onClick={item.open}
          >
            {item.icon}
            <span className="grow cut">{item.name}</span>
            <small className="cut">{item.kind}</small>
          </button>
        ))}
        {!matches.length && (
          <p className="note">No matches. Try a different name.</p>
        )}
      </div>
    </Dialog>
  );
}
