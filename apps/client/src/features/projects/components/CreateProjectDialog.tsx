import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { getApiErrorMessage } from "../../../lib/api-client";
import type { GitHubRepository } from "../../github/services/github-api";
import { useCreateProject } from "../hooks/use-create-project";
import {
  buildCreateProjectInput,
  type Project,
} from "../services/projects-api";

export function CreateProjectDialog({
  repository,
  onClose,
  onCreated,
}: {
  repository: GitHubRepository;
  onClose: () => void;
  onCreated: (project: Project, repository: GitHubRepository) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const createProjectMutation = useCreateProject();
  const submissionLock = useRef(false);
  const isSubmitting = createProjectMutation.isPending;

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !createProjectMutation.isPending) {
        onClose();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [createProjectMutation.isPending, onClose]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionLock.current || createProjectMutation.isPending) return;

    const resolvedName = name.trim() || repository.name;
    const resolvedDescription = description.trim();
    if (resolvedName.length > 100) {
      setValidationError("Project name must be 100 characters or fewer.");
      return;
    }
    if (resolvedDescription.length > 500) {
      setValidationError("Description must be 500 characters or fewer.");
      return;
    }

    setValidationError(null);
    setApiError(null);
    submissionLock.current = true;

    try {
      const project = await createProjectMutation.mutateAsync(
        buildCreateProjectInput(repository, name, description),
      );
      onCreated(project, repository);
      toast.success(`Project “${project.name}” created.`);
      onClose();
    } catch (error) {
      setApiError(
        getApiErrorMessage(error, "Could not create the project. Try again."),
      );
    } finally {
      submissionLock.current = false;
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (
          event.target === event.currentTarget &&
          !createProjectMutation.isPending
        ) {
          onClose();
        }
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-project-title"
        className="w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-[#11141d] shadow-[0_30px_100px_rgba(0,0,0,0.6)]"
      >
        <form onSubmit={(event) => void submit(event)}>
          <div className="border-b border-white/[0.07] px-5 py-4 sm:px-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-violet-200/75">
                  New project
                </p>
                <h2
                  id="create-project-title"
                  className="mt-1 text-lg font-semibold text-white"
                >
                  Create project
                </h2>
              </div>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onClose}
                aria-label="Close project dialog"
                className="rounded-lg px-2 py-1 text-lg leading-5 text-slate-500 hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
              >
                ×
              </button>
            </div>
            <div className="mt-4 rounded-xl border border-violet-200/10 bg-violet-200/[0.045] px-3.5 py-3">
              <p className="truncate text-sm font-medium text-slate-100">
                {repository.fullName || repository.name}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Owned by {repository.owner}
                {repository.defaultBranch
                  ? ` · default branch ${repository.defaultBranch}`
                  : ""}
              </p>
            </div>
          </div>

          <div className="space-y-4 px-5 py-4 sm:px-6">
            <label className="block text-xs font-medium text-slate-200">
              Project name{" "}
              <span className="font-normal text-slate-500">(optional)</span>
              <input
                autoFocus
                name="projectName"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setValidationError(null);
                }}
                maxLength={100}
                placeholder={repository.name}
                aria-describedby="project-name-help"
                className="mt-1.5 h-10 w-full rounded-lg border border-white/10 bg-[#0a0d14] px-3 text-sm text-white outline-none placeholder:text-slate-600 transition focus:border-violet-300/40"
              />
              <span
                id="project-name-help"
                className="mt-1 block text-[11px] text-slate-500"
              >
                Leave empty to use “{repository.name}”.
              </span>
            </label>

            <label className="block text-xs font-medium text-slate-200">
              Description{" "}
              <span className="font-normal text-slate-500">(optional)</span>
              <textarea
                name="projectDescription"
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                  setValidationError(null);
                }}
                maxLength={500}
                rows={3}
                placeholder="What is this project for?"
                className="mt-1.5 w-full resize-none rounded-lg border border-white/10 bg-[#0a0d14] px-3 py-2.5 text-sm leading-5 text-white outline-none placeholder:text-slate-600 transition focus:border-violet-300/40"
              />
              <span className="mt-1 block text-right text-[10px] text-slate-600">
                {description.length}/500
              </span>
            </label>

            {(validationError || apiError) && (
              <p
                role="alert"
                className="rounded-lg border border-rose-300/15 bg-rose-300/[0.06] px-3 py-2.5 text-xs leading-5 text-rose-200"
              >
                {validationError ?? apiError}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-white/[0.07] px-5 py-3.5 sm:px-6">
            <p className="hidden text-[10px] text-slate-500 sm:block">
              This adds a project record; it won’t clone the repository.
            </p>
            <div className="ml-auto flex gap-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onClose}
                className="h-9 rounded-lg px-3 text-xs font-medium text-slate-300 transition hover:bg-white/[0.06] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex h-9 min-w-32 items-center justify-center gap-2 rounded-lg bg-violet-200 px-4 text-xs font-semibold text-[#171223] transition hover:bg-violet-100 disabled:cursor-wait disabled:opacity-60"
              >
                {isSubmitting && (
                  <span
                    aria-hidden="true"
                    className="size-3 animate-spin rounded-full border-2 border-[#171223]/30 border-t-[#171223]"
                  />
                )}
                {isSubmitting ? "Creating…" : "Create project"}
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
