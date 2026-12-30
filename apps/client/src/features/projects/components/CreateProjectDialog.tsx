import { useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, Box, Folder } from "lucide-react";
import { Dialog, Failure, Spinner } from "@/components/ui";
import { GitHubIcon } from "@/components/ui/GitHubIcon";
import { useWorkspace } from "@/layouts/context";
import { Repositories } from "../../github/Repositories";
import { useCreateProject } from "../hooks/use-create-project";
import type { CreateProjectInput } from "../services/projects-api";

export function CreateProjectDialog({
  github,
  close,
}: {
  github: boolean;
  close: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      title="New project"
      close={close}
      busy={busy}
      variant="project-dialog"
    >
      <ProjectForm initialGitHub={github} onBusy={setBusy} />
    </Dialog>
  );
}
export function ProjectForm({
  initialGitHub = false,
  onBusy,
}: {
  initialGitHub?: boolean;
  onBusy?: (v: boolean) => void;
}) {
  const [github, setGitHub] = useState(initialGitHub);
  const [name, setName] = useState("");
  const create = useCreateProject();
  const { choose } = useWorkspace();
  const pending = useRef(false);
  function submit(data: CreateProjectInput) {
    if (pending.current) return;
    pending.current = true;
    onBusy?.(true);
    create.mutate(data, {
      onSuccess: (p) => {
        toast.success(github ? "Repository imported" : "Project created");
        choose(p.id);
        requestAnimationFrame(() =>
          document.querySelector<HTMLTextAreaElement>("#task-input")?.focus(),
        );
      },
      onSettled: () => {
        pending.current = false;
        onBusy?.(false);
      },
    });
  }
  const busy = create.isPending;
  return (
    <div className="stack project-form">
      <div className="seg" role="group" aria-label="Project source">
        <button
          aria-pressed={!github}
          disabled={busy}
          onClick={() => {
            create.reset();
            setGitHub(false);
          }}
        >
          <Box />
          Start empty
        </button>
        <button
          aria-pressed={github}
          disabled={busy}
          onClick={() => {
            create.reset();
            setGitHub(true);
          }}
        >
          <GitHubIcon />
          From GitHub
        </button>
      </div>
      <Failure error={create.error} />
      {github ? (
        <Repositories
          choose={(repositoryId) => submit({ repositoryId })}
          busy={busy}
        />
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) submit({ name });
          }}
        >
          <label className="field">
            Project name
            <div className="input-group">
              <Folder />
              <input
                data-focus
                required
                maxLength={100}
                value={name}
                disabled={busy}
                placeholder="my-project"
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <small>
              Starts with an empty Git repository. No GitHub account required.
            </small>
          </label>
          <button className="btn primary full" disabled={busy || !name.trim()}>
            {busy ? (
              <>
                <Spinner />
                Creating workspace…
              </>
            ) : (
              <>
                Create project
                <ArrowRight />
              </>
            )}
          </button>
        </form>
      )}
    </div>
  );
}
