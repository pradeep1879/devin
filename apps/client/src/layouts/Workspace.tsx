import { useState } from "react";
import { Link } from "react-router-dom";
import { useIsMutating } from "@tanstack/react-query";
import { ChevronRight, Pencil, FileDiff, Monitor } from "lucide-react";
import { Failure, Loading } from "@/components/ui";
import { useMessages } from "@/features/conversations/hooks";
import type { Conversation } from "@/features/conversations/api";
import { Transcript } from "@/features/conversations/Transcript";
import { TitleDialog } from "@/features/conversations/TitleDialog";
import { Composer } from "@/features/conversations/Composer";
import { useRun } from "@/features/runs/useRun";
import { Changes } from "@/features/changes/Changes";
import { Preview } from "@/features/preview/Preview";
import { usePreview } from "@/features/preview/usePreview";
import { useWorkspace } from "./context";
import { NavToggle } from "./Shell";
import { Split } from "./Split";

export function Workspace() {
  const { conversation } = useWorkspace();
  return conversation ? (
    <Room key={conversation.id} c={conversation} />
  ) : (
    <Loading kind="chat" />
  );
}
function Room({ c }: { c: Conversation }) {
  const { project } = useWorkspace();
  const messages = useMessages(c.id);
  const run = useRun(c, messages.data?.at(-1)?.runId);
  const publishing = useIsMutating({ mutationKey: ["publish", c.id] }) > 0;
  const [rename, setRename] = useState(false);
  const [panel, setPanel] = useState<"changes" | "preview" | null>(null);
  const preview = usePreview(c.id, panel === "preview");
  function toggle(target: typeof panel) {
    if (panel === target) return setPanel(null);
    setPanel(target);
    if (target === "preview") preview.launch();
  }
  return (
    <>
      <header className="bar room-bar">
        <NavToggle />
        <Link className="crumb cut" to={"/?project=" + c.projectId}>
          {project?.name}
        </Link>
        <ChevronRight className="crumb-arrow" size={14} />
        <strong className="cut" title={c.title}>
          {c.title}
        </strong>
        <button
          className="icon edit"
          title="Rename conversation"
          aria-label="Rename conversation"
          onClick={() => setRename(true)}
        >
          <Pencil size={14} />
        </button>
        <div className="row push views">
          <button
            className="btn small"
            title="Review changes and pull request"
            aria-label="Changes and pull request"
            aria-pressed={panel === "changes"}
            onClick={() => toggle("changes")}
          >
            <FileDiff />
            <span>Changes{c.prNumber ? " · #" + c.prNumber : ""}</span>
          </button>
          <button
            className="btn small"
            aria-label="Live preview"
            title="Live preview"
            aria-pressed={panel === "preview"}
            onClick={() => toggle("preview")}
          >
            <Monitor />
            <span>Preview</span>
          </button>
        </div>
      </header>
      <Split
        chat={
          <>
            <Failure error={messages.error} retry={() => messages.refetch()} />
            {messages.data ? (
              <Transcript
                messages={messages.data}
                active={run.active}
                status={run.status}
                failure={run.failure}
                text={run.text}
                onReview={
                  !panel &&
                  !run.active &&
                  !!c.currentCommit &&
                  c.baseCommit !== c.currentCommit
                    ? () => toggle("changes")
                    : undefined
                }
              />
            ) : (
              <div className="grow">
                {messages.isPending && (
                  <Loading kind="chat" label="Loading messages" />
                )}
              </div>
            )}
            <Composer
              run={run}
              disabled={!messages.data || publishing}
              branch={c.branchName || "Conversation branch"}
            />
          </>
        }
        panel={
          panel === "preview" ? (
            <Preview preview={preview} />
          ) : panel === "changes" && project ? (
            <Changes
              key={c.id}
              conversation={c}
              project={project}
              blocked={run.sending || publishing}
            />
          ) : null
        }
        name={panel === "preview" ? "Live preview" : "Changes"}
        close={() => setPanel(null)}
      />
      {rename && (
        <TitleDialog conversation={c} close={() => setRename(false)} />
      )}
    </>
  );
}
