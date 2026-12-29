import { useIsMutating } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { PanelLeft, Pencil, FileDiff, Monitor, X } from "lucide-react";
import { Dialog, Failure, Loading } from "@/components/ui";
import { useMessages, useThread } from "@/features/conversations/hooks";
import { useProject } from "@/features/projects/hooks/use-projects";
import type { Conversation } from "@/features/conversations/api";
import { Transcript } from "@/features/conversations/Transcript";
import { TitleDialog } from "@/features/conversations/TitleDialog";
import { Composer } from "@/features/conversations/Composer";
import { useRun } from "@/features/runs/useRun";
import { Changes } from "@/features/changes/Changes";
import { Preview } from "@/features/preview/Preview";
import { usePreview } from "@/features/preview/usePreview";
import { Sidebar } from "./Sidebar";

export function Workspace() {
  const { id = "" } = useParams();
  const thread = useThread(id);
  if (!thread.data)
    return (
      <div className="wrap py-8">
        <Link to="/">All projects</Link>
        {thread.isPending ? (
          <Loading rows={6} />
        ) : (
          <Failure error={thread.error} retry={() => thread.refetch()} />
        )}
      </div>
    );
  return <Room key={id} c={thread.data} />;
}
function Room({ c }: { c: Conversation }) {
  const project = useProject(c.projectId);
  const messages = useMessages(c.id);
  const run = useRun(c, messages.data?.at(-1)?.runId);
  const publishing = useIsMutating({ mutationKey: ["publish", c.id] }) > 0;
  const [rename, setRename] = useState(false);
  const [panel, setPanel] = useState<"changes" | "preview" | null>(null);
  const [sidebar, setSidebar] = useState(window.innerWidth >= 1100);
  const [drawer, setDrawer] = useState(false);
  const preview = usePreview(c.id, panel === "preview");
  useEffect(() => {
    const viewport = window.visualViewport;
    function resize() {
      document.documentElement.style.setProperty(
        "--room",
        (viewport?.height ?? window.innerHeight) + "px",
      );
    }
    resize();
    viewport?.addEventListener("resize", resize);
    return () => viewport?.removeEventListener("resize", resize);
  }, []);
  return (
    <div className="room">
      <header className="toolbar row">
        <button
          className="quiet"
          aria-label="Toggle sidebar"
          onClick={() =>
            window.innerWidth < 1100 ? setDrawer(true) : setSidebar(!sidebar)
          }
        >
          <PanelLeft />
        </button>
        <div className="grow min-w-0">
          <Link className="block truncate" to={"/?project=" + c.projectId}>
            {project.data?.name ?? "Projects"}
          </Link>
          <div className="row">
            <strong className="truncate" title={c.title}>
              {c.title}
            </strong>
            <button
              className="quiet edit"
              aria-label="Rename conversation"
              onClick={() => setRename(true)}
            >
              <Pencil size={14} />
            </button>
          </div>
        </div>
        <small
          role="status"
          className={
            run.active ? "mint" : run.status === "Run failed" ? "red" : ""
          }
        >
          {run.status}
        </small>
        <button
          title="Changes and pull request"
          aria-label="Changes and pull request"
          aria-pressed={panel === "changes"}
          onClick={() => setPanel(panel === "changes" ? null : "changes")}
        >
          <FileDiff />
          <span>Changes{c.prNumber ? " · #" + c.prNumber : ""}</span>
        </button>
        <button
          title="Live preview"
          aria-label="Live preview"
          aria-pressed={panel === "preview"}
          onClick={() => setPanel(panel === "preview" ? null : "preview")}
        >
          <Monitor />
          <span>Live preview</span>
        </button>
        {panel && (
          <button
            className="quiet"
            aria-label="Back to chat"
            onClick={() => setPanel(null)}
          >
            <X />
          </button>
        )}
      </header>
      <Failure error={project.error} retry={() => project.refetch()} />
      <div className={"bodyrow " + (panel ? "split" : "")}>
        {sidebar && (
          <aside>
            <Sidebar c={c} />
          </aside>
        )}
        <section className="chat">
          <Failure error={messages.error} retry={() => messages.refetch()} />
          {messages.data ? (
            <Transcript messages={messages.data} text={run.text} />
          ) : (
            <div className="column grow">
              {messages.isPending && <Loading />}
            </div>
          )}
          <Composer run={run} disabled={!messages.data || publishing} />
        </section>
        {panel && (
          <section className="inspector">
            {panel === "preview" ? (
              <Preview preview={preview} />
            ) : project.data ? (
              <Changes
                conversation={c}
                project={project.data}
                blocked={run.sending || publishing}
              />
            ) : (
              <Loading />
            )}
          </section>
        )}
      </div>
      {drawer && (
        <Dialog title="Conversations" close={() => setDrawer(false)}>
          <Sidebar c={c} />
        </Dialog>
      )}
      {rename && (
        <TitleDialog
          project={c.projectId}
          conversation={c}
          close={() => setRename(false)}
        />
      )}
    </div>
  );
}
