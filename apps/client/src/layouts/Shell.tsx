import { useEffect, useState } from "react";
import {
  Outlet,
  useMatch,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { toast } from "sonner";
import { Menu, PanelLeftOpen } from "lucide-react";
import {
  Dialog,
  Failure,
  GoHome,
  Loading,
  ShortcutHelp,
} from "@/components/ui";
import { readPref, savePref, useNarrow } from "@/lib/preferences";
import { Account } from "@/features/home/Account";
import { useConversations, useThread } from "@/features/conversations/hooks";
import { useProjects } from "@/features/projects/hooks/use-projects";
import { CreateProjectDialog } from "@/features/projects/components/CreateProjectDialog";
import { Sidebar, SearchDialog } from "./Sidebar";
import { WorkspaceContext, useWorkspace, type WorkspaceState } from "./context";

type Modal =
  "empty" | "github" | "account" | "search" | "shortcuts" | "nav" | null;
export function Shell({
  name,
  email,
  userId,
}: {
  name: string;
  email: string;
  userId: string;
}) {
  const narrow = useNarrow();
  const [collapsed, setCollapsed] = useState(
    () => readPref("collapse") === "yes",
  );
  const [modal, setModal] = useState<Modal>(null);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const id = useMatch("/conversations/:id")?.params.id ?? "";
  const current = useThread(id);
  const projects = useProjects();
  const list = projects.data ?? [];
  const remembered = "project:" + userId;
  const requested = id
    ? current.data?.projectId
    : params.get("project") || readPref(remembered);
  const project =
    list.find((p) => p.id === requested) ?? (id ? undefined : list[0]);
  const threads = useConversations(project?.id ?? "");
  const loading = projects.isPending || (!!id && current.isPending);
  const close = () => setModal(null);
  useEffect(() => {
    if (project) savePref(remembered, project.id);
  }, [project?.id, remembered]);
  useEffect(() => {
    if (params.get("setup") === "complete") {
      toast.success("GitHub access updated", { id: "setup" });
      setModal("github");
      setParams({}, { replace: true });
    }
  }, [params, setParams]);
  useEffect(() => {
    document.title =
      (current.data?.title || project?.name || "Workspace") + " · Cloud Agent";
  }, [current.data?.title, project?.name]);
  useEffect(() => {
    if (!narrow && modal === "nav") close();
  }, [narrow, modal]);
  function choose(projectId: string) {
    close();
    navigate("/?project=" + encodeURIComponent(projectId));
  }
  function newChat() {
    close();
    if (!project) {
      setModal("empty");
      return;
    }
    if (id) choose(project.id);
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>("#task-input")?.focus(),
    );
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || document.querySelector("dialog[open]"))
        return;
      if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        setModal("search");
      }
      if (e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        newChat();
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });
  const value: WorkspaceState = {
    name,
    email,
    project,
    projects: list,
    threads,
    conversation: id ? current.data : undefined,
    loading,
    choose,
    newChat,
    search: () => setModal("search"),
    account: () => setModal("account"),
    shortcuts: () => setModal("shortcuts"),
    openProject: (mode = "empty") => setModal(mode),
    navHidden: narrow || collapsed,
    toggleNav() {
      if (narrow) {
        setModal(modal === "nav" ? null : "nav");
        return;
      }
      savePref("collapse", collapsed ? "no" : "yes");
      setCollapsed(!collapsed);
    },
  };
  const failed =
    (!!id && !current.data && current.error) ||
    (!projects.data && projects.error);
  return (
    <WorkspaceContext.Provider value={value}>
      <div className="shell">
        {!value.navHidden && (
          <aside className="rail">
            <Sidebar close={close} />
          </aside>
        )}
        <div className="stage">
          {loading || failed || (id && !project) ? (
            <>
              <header className="bar">
                <NavToggle />
                <span>Workspace</span>
              </header>
              <section className="frame">
                {loading ? (
                  <Loading rows={4} kind="page" label="Opening workspace" />
                ) : (
                  <div className="empty">
                    <Failure
                      error={
                        failed || new Error("This project isn’t available.")
                      }
                      retry={() => {
                        void projects.refetch();
                        if (id) void current.refetch();
                      }}
                    />
                    <GoHome />
                  </div>
                )}
              </section>
            </>
          ) : (
            <Outlet />
          )}
        </div>
      </div>
      {modal === "nav" && (
        <Dialog close={close} variant="drawer" title="Workspace navigation">
          <Sidebar close={close} />
        </Dialog>
      )}
      {modal === "search" && <SearchDialog close={close} />}
      {modal === "account" && (
        <Account name={name} email={email} close={close} />
      )}
      {modal === "shortcuts" && <ShortcutHelp close={close} />}
      {(modal === "empty" || modal === "github") && (
        <CreateProjectDialog github={modal === "github"} close={close} />
      )}
    </WorkspaceContext.Provider>
  );
}
export function NavToggle() {
  const { navHidden, toggleNav } = useWorkspace();
  const small = useNarrow();
  return navHidden ? (
    <button
      className="icon"
      aria-label="Open sidebar"
      title="Open sidebar"
      onClick={toggleNav}
    >
      {small ? <Menu /> : <PanelLeftOpen />}
    </button>
  ) : null;
}
