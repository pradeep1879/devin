import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import type { ChangeEvent, ReactNode } from "react";
import { authClient } from "../../auth/services/auth-client";
import { CreateProjectDialog } from "../../projects/components/CreateProjectDialog";
import { useProjects } from "../../projects/hooks/use-projects";
import type { Project, ProjectListItem } from "../../projects/services/projects-api";
import { getApiErrorMessage } from "../../../lib/api-client";
import {
  getGitHubInstallations,
  getGitHubRepositories,
  startGitHubInstallation,
  type GitHubInstallation,
  type GitHubRepository,
} from "../../github/services/github-api";

function Mark({ small = false }: { small?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center rounded-xl bg-white text-slate-950 ${small ? "size-8" : "size-10"}`}
    >
      <svg
        viewBox="0 0 24 24"
        className={small ? "size-5" : "size-6"}
        fill="currentColor"
      >
        <path d="M12 1.8 18.2 5.4v7.2L12 16.2l-6.2-3.6V5.4L12 1.8Zm0 12 6.2 3.6v1.2L12 22.2l-6.2-3.6v-1.2L12 13.8Z" />
      </svg>
    </span>
  );
}

function GitHubIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.55.1.76-.24.76-.53v-2.07c-3.1.68-3.76-1.32-3.76-1.32-.5-1.29-1.24-1.64-1.24-1.64-1.02-.7.08-.69.08-.69 1.12.08 1.71 1.15 1.71 1.15 1 .1.8 2.16 3.4 1.53.1-.73.4-1.22.72-1.5-2.48-.28-5.09-1.24-5.09-5.52 0-1.22.44-2.22 1.15-3-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.05 1.15a10.6 10.6 0 0 1 5.55 0c2.12-1.45 3.05-1.15 3.05-1.15.61 1.54.23 2.68.12 2.96.71.78 1.14 1.78 1.14 3 0 4.3-2.61 5.24-5.1 5.51.4.34.76 1 .76 2.03V22c0 .3.2.64.77.53A11.1 11.1 0 0 0 12 .9Z" />
    </svg>
  );
}

function FolderIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
    >
      <path d="M3 6.8A1.8 1.8 0 0 1 4.8 5h5l2 2h7.4A1.8 1.8 0 0 1 21 8.8v8.4a1.8 1.8 0 0 1-1.8 1.8H4.8A1.8 1.8 0 0 1 3 17.2V6.8Z" />
      <path d="M3.5 9h17" />
    </svg>
  );
}

function RepositoryIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
    >
      <path d="M5 4.5h14A1.5 1.5 0 0 1 20.5 6v12a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18V6A1.5 1.5 0 0 1 5 4.5Z" />
      <path d="M8 4.5v15M8 8h12.5" />
    </svg>
  );
}

function SidebarButton({
  label,
  active = false,
  children,
}: {
  label: string;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`flex size-11 items-center justify-center rounded-xl transition ${active ? "bg-white/10 text-white" : "text-slate-500 hover:bg-white/5 hover:text-slate-200"}`}
    >
      {children}
    </button>
  );
}

function repositoryName(repository: GitHubRepository) {
  return repository.fullName || `${repository.owner}/${repository.name}`;
}

function installationManageUrl(installation: GitHubInstallation): string {
  if (installation.htmlUrl) return installation.htmlUrl;
  if (installation.accountType.toLowerCase() === "organization") {
    return `https://github.com/organizations/${encodeURIComponent(installation.accountLogin)}/settings/installations/${installation.installationId}`;
  }
  return `https://github.com/settings/installations/${installation.installationId}`;
}

type FolderSelection = { name: string; fileCount: number };
type ProjectSelection = {
  project: Project | ProjectListItem;
  repository: GitHubRepository | null;
};
type HomeSession = {
  id: string;
  initialMessage: string;
  repositories: GitHubRepository[];
  projects: ProjectSelection[];
  folder: FolderSelection | null;
};

function sameRepository(a: GitHubRepository, b: GitHubRepository) {
  return (
    a.repositoryId === b.repositoryId &&
    a.installation.installationId === b.installation.installationId
  );
}

export function HomePage({ name }: { name: string }) {
  const projectsQuery = useProjects();
  const [searchParams, setSearchParams] = useSearchParams();
  const [installations, setInstallations] = useState<GitHubInstallation[]>([]);
  const [repositories, setRepositories] = useState<GitHubRepository[]>([]);
  const [installationsLoading, setInstallationsLoading] = useState(true);
  const [repositoriesLoading, setRepositoriesLoading] = useState(true);
  const [installationsError, setInstallationsError] = useState<string | null>(
    null,
  );
  const [repositoriesError, setRepositoriesError] = useState<string | null>(
    null,
  );
  const [refreshKey, setRefreshKey] = useState(0);
  const [connecting, setConnecting] = useState(false);
  const [githubSettingsOpen, setGitHubSettingsOpen] = useState(false);
  const [projectDialogRepository, setProjectDialogRepository] =
    useState<GitHubRepository | null>(null);
  const [prompt, setPrompt] = useState("");
  const [repositoryMenuOpen, setRepositoryMenuOpen] = useState(false);
  const [selectedRepositories, setSelectedRepositories] = useState<
    GitHubRepository[]
  >([]);
  const [selectedProjects, setSelectedProjects] = useState<ProjectSelection[]>(
    [],
  );
  const [selectedFolder, setSelectedFolder] = useState<FolderSelection | null>(
    null,
  );
  const [sessions, setSessions] = useState<HomeSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [sidebarProjectPickerOpen, setSidebarProjectPickerOpen] =
    useState(false);
  const folderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchParams.get("setup") !== "complete") return;
    toast.success("GitHub is connected and repositories are ready.");
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const controller = new AbortController();
    setInstallationsLoading(true);
    getGitHubInstallations(controller.signal)
      .then((items) => {
        setInstallations(items);
        setInstallationsError(null);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setInstallationsError(
            error instanceof Error
              ? error.message
              : "Could not load GitHub installations",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setInstallationsLoading(false);
      });
    return () => controller.abort();
  }, [refreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    setRepositoriesLoading(true);
    getGitHubRepositories({}, controller.signal)
      .then((items) => {
        setRepositories(items);
        setRepositoriesError(null);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setRepositoriesError(
            error instanceof Error
              ? error.message
              : "Could not load GitHub repositories",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setRepositoriesLoading(false);
      });
    return () => controller.abort();
  }, [refreshKey]);

  const activeInstallations = useMemo(
    () =>
      installations.filter((installation) => installation.status === "ACTIVE"),
    [installations],
  );
  const githubConnected = activeInstallations.length > 0;
  const activeSession =
    sessions.find((session) => session.id === activeSessionId) ?? null;
  const activeProject =
    selectedProjects.find((item) => item.project.id === activeProjectId)
      ?.project ??
    projectsQuery.data?.find((project) => project.id === activeProjectId);
  const activeProjectName = activeProject?.name;

  async function connectGitHub() {
    setConnecting(true);
    try {
      window.location.assign(await startGitHubInstallation());
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not start GitHub setup",
      );
      setConnecting(false);
    }
  }

  async function signOut() {
    try {
      const result = await authClient.signOut();
      if (result.error)
        toast.error(
          result.error.message ?? "Could not sign out. Please try again.",
        );
    } catch {
      toast.error("Could not sign out. Please try again.");
    }
  }

  function openFolderPicker() {
    const input = folderInputRef.current;
    if (!input) return;
    input.setAttribute("webkitdirectory", "");
    input.setAttribute("directory", "");
    input.click();
  }

  function handleFolderSelection(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    if (!files.length) return;
    const firstPath =
      files[0]?.webkitRelativePath ?? files[0]?.name ?? "Selected folder";
    const folderName = firstPath.split("/")[0] || "Selected folder";
    setSelectedFolder({ name: folderName, fileCount: files.length });
    setSelectedRepositories([]);
    setSelectedProjects([]);
    event.currentTarget.value = "";
  }

  function chooseRepository(repository: GitHubRepository) {
    setProjectDialogRepository(repository);
    setRepositoryMenuOpen(false);
  }

  function handleProjectCreated(
    project: Project,
    repository: GitHubRepository,
  ) {
    setSelectedRepositories((current) =>
      current.some((item) => sameRepository(item, repository))
        ? current
        : [...current, repository],
    );
    setSelectedProjects((current) => [
      ...current.filter((item) => item.repository?.id !== repository.id),
      { project, repository },
    ]);
    setSelectedFolder(null);
    setActiveSessionId(null);
    setActiveProjectId(project.id);
  }

  function startNewSession() {
    setPrompt("");
    setSelectedRepositories([]);
    setSelectedProjects([]);
    setSelectedFolder(null);
    setActiveSessionId(null);
    setActiveProjectId(null);
    setRepositoryMenuOpen(false);
  }

  function openSession(session: HomeSession) {
    setActiveSessionId(session.id);
    setPrompt("");
    setSelectedRepositories(session.repositories);
    setSelectedProjects(session.projects);
    setSelectedFolder(session.folder);
    setActiveProjectId(session.projects[0]?.project.id ?? null);
    setRepositoryMenuOpen(false);
  }

  function switchProject(project: ProjectListItem) {
    setActiveProjectId(project.id);
    setSidebarProjectPickerOpen(false);
    const latestProjectSession = sessions.find((session) =>
      session.projects.some((item) => item.project.id === project.id),
    );
    if (latestProjectSession) {
      openSession(latestProjectSession);
      return;
    }

    const repository = repositories.find(
      (item) => item.id === project.githubRepositoryId,
    ) ?? null;
    setActiveSessionId(null);
    setPrompt("");
    setSelectedProjects([{ project, repository }]);
    setSelectedRepositories(repository ? [repository] : []);
    setSelectedFolder(null);
    setRepositoryMenuOpen(false);
  }

  function submitPrompt() {
    const initialMessage = prompt.trim();
    if (
      !initialMessage ||
      (!selectedRepositories.length && !selectedFolder && !selectedProjects.length)
    )
      return;
    const session: HomeSession = {
      id: crypto.randomUUID(),
      initialMessage,
      repositories: selectedRepositories,
      projects: selectedProjects,
      folder: selectedFolder,
    };
    setSessions((current) => [session, ...current]);
    setActiveSessionId(session.id);
    setPrompt("");
    setRepositoryMenuOpen(false);
    toast.info(
      "Session added to your recent list. Task execution is not connected yet.",
    );
  }

  return (
    <div className="fixed inset-0 z-10 flex min-h-screen w-screen overflow-hidden bg-[#090b12] text-slate-100">
      <nav
        className="flex w-[64px] shrink-0 flex-col items-center gap-2 border-r border-white/[0.07] bg-[#0b0d14] px-2 py-4 sm:w-[76px] sm:px-3"
        aria-label="Primary"
      >
        <div className="mb-4 flex size-11 items-center justify-center text-white">
          <Mark small />
        </div>
        <SidebarButton label="Home" active>
          <svg
            viewBox="0 0 24 24"
            className="size-5"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1V10Z" />
          </svg>
        </SidebarButton>
        <SidebarButton label="Agents">
          <svg
            viewBox="0 0 24 24"
            className="size-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <rect x="4" y="6" width="16" height="13" rx="3" />
            <path d="M9 6V4h6v2M9 12h.01M15 12h.01M9 16h6" />
          </svg>
        </SidebarButton>
        <SidebarButton label="Search">
          <svg
            viewBox="0 0 24 24"
            className="size-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <circle cx="10.8" cy="10.8" r="6.8" />
            <path d="m16 16 4.5 4.5" />
          </svg>
        </SidebarButton>
        <button
          type="button"
          onClick={() => setGitHubSettingsOpen(true)}
          title="GitHub integration"
          aria-label="GitHub integration"
          className="flex size-11 items-center justify-center rounded-xl text-slate-500 transition hover:bg-white/5 hover:text-slate-200"
        >
          <GitHubIcon className="size-5" />
        </button>
        <div className="mt-auto flex flex-col gap-2">
          <SidebarButton label="Help">
            <span className="text-lg">?</span>
          </SidebarButton>
          <SidebarButton label="Settings">
            <svg
              viewBox="0 0 24 24"
              className="size-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="3" />
              <path
                d="m19.4 15 .1.1 1.1 1.9-1.8 3.1-2.1-.6a8 8 0 0 1-1.7 1l-.4 2.2H9.4L9 20.5a8 8 0 0 1-1.7-1l-2.1.6-1.8-3.1 1.1-1.9A8 8 0 0 1 4.4 13l-2-1.2V8.2l2-.8a8 8 0 0 1 1-1.8L4.8 3.5 8 1.8l1.8 1.1a8 8 0 0 1 2.2 0l1.8-1.1 3.2 1.7-.6 2.1a8 8 0 0 1 1 1.8l2 .8v3.6l-2 1.2a8 8 0 0 1-.1 2Z"
                transform="translate(1 1) scale(.91)"
              />
            </svg>
          </SidebarButton>
        </div>
      </nav>

      <aside
        className="hidden w-[260px] shrink-0 flex-col border-r border-white/[0.07] bg-[#0e1018] px-4 py-5 md:flex lg:w-[286px]"
        aria-label="Projects and chats"
      >
        <div className="flex items-center justify-between px-1">
          <h1 className="text-[15px] font-semibold tracking-wide text-slate-100">
            Projects
          </h1>
        </div>
        <button
          type="button"
          onClick={() => setSidebarProjectPickerOpen(true)}
          className="mt-5 flex h-11 items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.055] px-4 text-sm font-medium text-slate-100 transition hover:border-white/[0.12] hover:bg-white/[0.09]"
        >
          <span className="text-xl leading-none">+</span> Create project
        </button>

        <div className="mt-7 px-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
          Your projects
        </div>
        {projectsQuery.isLoading ? (
          <p className="mt-3 px-3 text-sm text-slate-500">Loading projects…</p>
        ) : projectsQuery.isError ? (
          <div className="mt-3 px-3" role="alert">
            <p className="text-sm leading-5 text-rose-200">
              {getApiErrorMessage(
                projectsQuery.error,
                "Could not load projects. Try again.",
              )}
            </p>
            <button
              type="button"
              onClick={() => void projectsQuery.refetch()}
              className="mt-2 text-xs font-medium text-violet-200 hover:text-white"
            >
              Try again
            </button>
          </div>
        ) : projectsQuery.data?.length ? (
          <div className="mt-3 max-h-[38vh] space-y-1 overflow-y-auto pr-1">
            {projectsQuery.data.map((project) => (
              <button
                key={project.id}
                type="button"
                onClick={() => switchProject(project)}
                className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${activeProjectId === project.id ? "border-violet-300/20 bg-violet-300/[0.08]" : "border-transparent hover:border-white/[0.06] hover:bg-white/[0.035]"}`}
              >
                <span className="block truncate text-[13px] font-medium text-slate-200">
                  {project.name}
                </span>
                <span className="mt-1 block truncate text-[11px] text-slate-500">
                  {project.githubRepository?.fullName ?? "GitHub project"}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="mt-3 px-3 text-sm leading-5 text-slate-500">
            Create a project to start a project chat.
          </div>
        )}

        <div className="mt-6 px-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
          {activeProjectId ? "Project chats" : "Recent chats"}
        </div>
        {(() => {
          const visibleSessions = activeProjectId
            ? sessions.filter((session) =>
                session.projects.some((item) => item.project.id === activeProjectId),
              )
            : sessions;
          return visibleSessions.length ? (
            <div className="mt-3 min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
              {visibleSessions.map((session) => (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => openSession(session)}
                  className={`w-full rounded-xl border px-3 py-3 text-left transition ${activeSessionId === session.id ? "border-violet-300/20 bg-violet-300/[0.08]" : "border-transparent hover:border-white/[0.06] hover:bg-white/[0.035]"}`}
                >
                  <span className="line-clamp-2 block text-[13px] leading-5 text-slate-200">
                    {session.initialMessage}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="mt-3 px-3 text-sm leading-5 text-slate-500">
              {activeProjectId
                ? "Chats for this project will appear here."
                : "Your recent chats will appear here."}
            </div>
          );
        })()}

        <div className="mt-auto border-t border-white/[0.07] pt-4">
          <div className="flex items-center gap-3 px-2">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-violet-300/15 text-xs font-semibold text-violet-100">
              {name.slice(0, 1).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm text-slate-300">
              {name}
            </span>
            <button
              onClick={() => void signOut()}
              className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-white/5 hover:text-white"
            >
              Sign out
            </button>
          </div>
        </div>
      </aside>

      <main className="relative flex min-w-0 flex-1 flex-col overflow-y-auto bg-[radial-gradient(ellipse_at_52%_34%,rgba(94,72,174,0.13),transparent_43%),linear-gradient(145deg,#0b0d14_0%,#090b11_55%,#0b0d15_100%)]">
        <header className="flex h-[68px] shrink-0 items-center justify-between border-b border-white/[0.055] px-5 sm:px-8">
          <div className="flex items-center gap-3 md:hidden">
            <Mark small />
            <span className="text-sm font-semibold">Cloud Agent</span>
          </div>
          <div className="hidden items-center gap-2 text-sm font-medium text-slate-400 md:flex">
            <span>Workspace</span>
            <span className="text-slate-700">/</span>
            <span className="max-w-[320px] truncate text-slate-200">
              {activeSession?.initialMessage ?? activeProjectName ?? "New session"}
            </span>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <button
              type="button"
              onClick={() => setGitHubSettingsOpen(true)}
              className="hidden items-center gap-2 rounded-full border border-white/[0.07] bg-white/[0.025] px-3 py-1.5 text-xs text-slate-300 transition hover:border-white/15 hover:bg-white/[0.05] sm:flex"
            >
              <span
                className={`size-1.5 rounded-full ${githubConnected ? "bg-emerald-400" : "bg-slate-500"}`}
              />
              GitHub {githubConnected ? "connected" : "not connected"}
              <span className="text-slate-500">· Settings</span>
            </button>
            <span className="flex size-8 items-center justify-center rounded-full bg-white/10 text-xs font-medium text-slate-200">
              {name.slice(0, 1).toUpperCase()}
            </span>
          </div>
        </header>

        <section className="flex flex-1 flex-col items-center justify-center px-4 py-12 sm:px-8">
          {activeSession ? (
            <div className="mb-9 w-full max-w-[820px] self-center">
              <div className="mb-4 flex flex-wrap gap-2">
                {activeSession.repositories.map((repository) => (
                  <span
                    key={`${activeSession.id}:${repository.installation.installationId}:${repository.repositoryId}`}
                    className="inline-flex items-center gap-2 rounded-full border border-violet-200/15 bg-violet-200/[0.06] px-3 py-1.5 text-xs text-violet-100"
                  >
                    <GitHubIcon /> {repositoryName(repository)}
                  </span>
                ))}
                {activeSession.projects.map(({ project }) => (
                  <span
                    key={`${activeSession.id}:project:${project.id}`}
                    className="inline-flex items-center gap-2 rounded-full border border-emerald-200/15 bg-emerald-200/[0.06] px-3 py-1.5 text-xs text-emerald-100"
                  >
                    Project · {project.name}
                  </span>
                ))}
                {activeSession.folder && (
                  <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-slate-200">
                    <FolderIcon /> {activeSession.folder.name}
                  </span>
                )}
              </div>
              <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-md border border-violet-200/10 bg-violet-200/[0.07] px-5 py-4 text-left text-sm leading-6 text-slate-100">
                {activeSession.initialMessage}
              </div>
            </div>
          ) : (
            <div className="mb-9 w-full max-w-[820px] text-center">
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-violet-200/10 bg-violet-200/[0.045] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.19em] text-violet-200/80">
                <Mark small /> Your workspace
              </div>
              <h1 className="text-[38px] font-semibold tracking-[-0.045em] text-white sm:text-5xl">
                What are we building today?
              </h1>
              <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-slate-400 sm:text-[15px]">
                Start with a connected repository or bring in a project folder.
              </p>
            </div>
          )}
          <div className="w-full max-w-[820px]">
            {!githubConnected && !installationsLoading && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-200/[0.09] bg-violet-200/[0.035] px-4 py-3.5 text-sm text-slate-300">
                <span>
                  Choose a GitHub repository or add a folder from your computer.
                </span>
                <button
                  onClick={() => void connectGitHub()}
                  disabled={connecting}
                  className="inline-flex items-center gap-2 font-medium text-white hover:text-violet-200 disabled:opacity-60"
                >
                  <GitHubIcon /> {connecting ? "Opening…" : "Connect GitHub"}
                </button>
              </div>
            )}
            {githubConnected &&
              repositories.length === 0 &&
              !repositoriesLoading && (
                <div className="mb-4 rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 py-3.5 text-sm text-slate-300">
                  Your GitHub App is connected. Choose repositories in GitHub
                  settings, or add a folder below.
                </div>
              )}

            <div className="overflow-visible rounded-2xl border border-white/[0.11] bg-[#11141d]/95 shadow-[0_24px_90px_rgba(0,0,0,0.42),0_0_0_1px_rgba(155,125,255,0.025)] backdrop-blur-xl transition focus-within:border-violet-300/30 focus-within:shadow-[0_24px_90px_rgba(0,0,0,0.45),0_0_36px_rgba(132,100,255,0.08)]">
              {activeProject && (
                <div className="flex items-center px-5 pt-4 sm:px-6">
                  <span
                    title={`Project: ${activeProject.name}`}
                    aria-label={`Current project: ${activeProject.name}`}
                    className="inline-flex max-w-full items-center gap-2 rounded-xl border border-violet-200/15 bg-violet-200/[0.07] px-3 py-2 text-xs text-violet-100"
                  >
                    <FolderIcon />
                    <span className="shrink-0 text-violet-200/65">Project</span>
                    <span className="max-w-[260px] truncate font-medium text-slate-100">
                      {activeProject.name}
                    </span>
                  </span>
                </div>
              )}
              <textarea
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                rows={4}
                placeholder="Ask Cloud Agent anything…"
                className="block min-h-[152px] w-full resize-none bg-transparent px-5 pt-5 text-base leading-7 text-white outline-none placeholder:text-slate-500 sm:px-6"
                aria-label="Describe your task"
              />

              {!activeProject &&
                (selectedRepositories.length > 0 || selectedFolder) && (
                <div className="px-5 pb-3 sm:px-6">
                  {selectedRepositories.length ? (
                    <div className="flex flex-wrap gap-2">
                      {selectedRepositories.map((repository) => (
                        <div
                          key={`${repository.installation.installationId}:${repository.repositoryId}`}
                          className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-2xl border border-violet-200/15 bg-violet-200/[0.07] px-3 py-2 text-xs text-violet-100"
                          title={repositoryName(repository)}
                        >
                          <GitHubIcon />
                          <span className="max-w-[260px] truncate">
                            {repositoryName(repository)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedProjects((current) =>
                                current.filter(
                                  (item) =>
                                    item.repository?.id !== repository.id,
                                ),
                              );
                              setSelectedRepositories((current) =>
                                current.filter(
                                  (item) => !sameRepository(item, repository),
                                ),
                              );
                            }}
                            className="ml-1 text-violet-200/60 hover:text-white"
                            aria-label={`Remove ${repositoryName(repository)}`}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    selectedFolder && (
                      <div className="inline-flex max-w-full items-center gap-2 rounded-lg border border-white/10 bg-white/[0.05] px-3 py-2 text-xs text-slate-200">
                        <FolderIcon />
                        <span className="truncate">{selectedFolder.name}</span>
                        <span className="text-slate-500">
                          {selectedFolder.fileCount} files
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedFolder(null)}
                          className="ml-1 text-slate-500 hover:text-white"
                          aria-label="Remove selected folder"
                        >
                          ×
                        </button>
                      </div>
                    )
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.07] bg-black/10 px-3 py-3 sm:px-4">
                <div className="relative">
                  <button
                    onClick={() => setRepositoryMenuOpen((open) => !open)}
                    className={`inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm transition ${selectedRepositories.length ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/[0.07]"}`}
                    aria-expanded={repositoryMenuOpen}
                  >
                    <GitHubIcon /> Repositories
                    {!activeProject && selectedRepositories.length > 0 &&
                      ` · ${selectedRepositories.length}`}{" "}
                    <span className="text-slate-500">⌄</span>
                  </button>
                  {repositoryMenuOpen && (
                    <div className="absolute bottom-12 left-0 z-20 max-h-72 w-[min(340px,calc(100vw-112px))] overflow-y-auto rounded-xl border border-white/10 bg-[#222] p-2 shadow-2xl">
                      {repositoriesLoading ? (
                        <p className="px-3 py-3 text-sm text-slate-500">
                          Loading repositories…
                        </p>
                      ) : repositoriesError ? (
                        <p className="px-3 py-3 text-sm text-rose-200">
                          {repositoriesError}
                        </p>
                      ) : repositories.length > 0 ? (
                        repositories.map((repository) => {
                          const selected = selectedRepositories.some((item) =>
                            sameRepository(item, repository),
                          );
                          return (
                            <button
                              key={`${repository.installation.installationId}:${repository.repositoryId}`}
                              onClick={() => chooseRepository(repository)}
                              aria-pressed={selected}
                              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition ${selected ? "bg-violet-300/[0.1] text-violet-100" : "text-slate-200 hover:bg-white/[0.08]"}`}
                            >
                              <RepositoryIcon />
                              <span className="min-w-0 flex-1 truncate">
                                {repositoryName(repository)}
                              </span>
                              <span className="text-[10px] text-slate-500">
                                {selected ? "Selected" : repository.visibility}
                              </span>
                            </button>
                          );
                        })
                      ) : (
                        <div className="px-3 py-3 text-sm text-slate-400">
                          <p>
                            {githubConnected
                              ? "No repositories are available yet."
                              : "Connect GitHub to use a repository."}
                          </p>
                          {!githubConnected && (
                            <button
                              onClick={() => void connectGitHub()}
                              className="mt-2 text-violet-200 hover:text-white"
                            >
                              Connect GitHub →
                            </button>
                          )}
                        </div>
                      )}
                      {repositories.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setRepositoryMenuOpen(false)}
                          className="mt-1 w-full rounded-lg border-t border-white/[0.07] px-3 py-2.5 text-left text-xs font-medium text-violet-200 hover:bg-white/[0.05]"
                        >
                          Done
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <button
                  onClick={openFolderPicker}
                  className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-slate-300 transition hover:bg-white/[0.07]"
                  title="Select a folder from your computer"
                >
                  <FolderIcon /> Files
                </button>
                <input
                  ref={folderInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={handleFolderSelection}
                  aria-label="Select project folder"
                />

                <div className="ml-auto flex items-center gap-2">
                  <span className="hidden text-xs text-slate-500 sm:inline">
                    Normal
                  </span>
                  <button
                    aria-label="Voice input"
                    title="Voice input"
                    className="flex size-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.07] hover:text-white"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="size-5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      aria-hidden="true"
                    >
                      <rect x="9" y="3" width="6" height="12" rx="3" />
                      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21m-3 0h6" />
                    </svg>
                  </button>
                  <button
                    onClick={submitPrompt}
                    disabled={
                      !prompt.trim() ||
                      (!selectedRepositories.length && !selectedFolder && !selectedProjects.length)
                    }
                    aria-label="Send task"
                    title="Send task"
                    className="flex h-9 items-center justify-center gap-1 rounded-xl bg-gradient-to-b from-violet-200 to-violet-300 px-3 font-medium text-[#171223] shadow-[0_4px_16px_rgba(150,115,255,0.16)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:bg-none disabled:text-slate-600 disabled:shadow-none"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="size-5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      aria-hidden="true"
                    >
                      <path d="M12 19V5m-7 7 7-7 7 7" />
                    </svg>
                    <span className="hidden sm:inline">Send</span>
                  </button>
                </div>
              </div>
            </div>
            {!activeProject && (
              <p className="mt-4 text-center text-xs text-slate-500">
                {selectedRepositories.length
                ? `${selectedRepositories.length} ${selectedRepositories.length === 1 ? "repository" : "repositories"} selected for this session`
                : selectedFolder
                  ? `${selectedFolder.name} · ${selectedFolder.fileCount} files selected`
                  : "Choose repositories or add a folder to start a session."}
              </p>
            )}
          </div>
        </section>

        <footer className="px-5 pb-4 text-center text-[11px] text-slate-600">
          Cloud Agent can make mistakes. Review changes before applying them.
        </footer>
      </main>

      {githubSettingsOpen && (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget)
              setGitHubSettingsOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="github-settings-title"
            className="w-full max-w-xl overflow-hidden rounded-3xl border border-white/10 bg-[#11141d] shadow-[0_30px_100px_rgba(0,0,0,0.6)]"
          >
            <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] px-6 py-5 sm:px-7">
              <div>
                <div className="mb-3 inline-flex size-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-200">
                  <GitHubIcon className="size-5" />
                </div>
                <h2
                  id="github-settings-title"
                  className="text-xl font-semibold tracking-tight text-white"
                >
                  GitHub access
                </h2>
                <p className="mt-1.5 text-sm leading-5 text-slate-400">
                  Connect the GitHub App and manage which repositories are
                  available in your workspace.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGitHubSettingsOpen(false)}
                aria-label="Close GitHub settings"
                className="rounded-lg px-2 py-1 text-lg text-slate-500 transition hover:bg-white/[0.06] hover:text-white"
              >
                ×
              </button>
            </div>

            <div className="space-y-5 px-6 py-5 sm:px-7">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4">
                <div>
                  <p className="text-sm font-medium text-white">
                    {githubConnected ? "GitHub is connected" : "Connect GitHub"}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    {githubConnected
                      ? `${repositories.length} repositories available in this workspace`
                      : "Add a GitHub App installation to browse your repositories."}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={connecting}
                  onClick={() => void connectGitHub()}
                  className="inline-flex items-center gap-2 rounded-xl bg-violet-200 px-4 py-2.5 text-xs font-semibold text-[#171223] transition hover:bg-violet-100 disabled:cursor-wait disabled:opacity-60"
                >
                  <GitHubIcon />
                  {connecting
                    ? "Opening GitHub…"
                    : githubConnected
                      ? "Add or update access"
                      : "Connect GitHub"}
                </button>
              </div>

              <div>
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                    App installations
                  </h3>
                  <button
                    type="button"
                    onClick={() => setRefreshKey((value) => value + 1)}
                    className="text-xs text-slate-400 transition hover:text-white"
                  >
                    Refresh
                  </button>
                </div>
                {installationsLoading ? (
                  <div
                    className="rounded-xl border border-white/[0.06] px-4 py-4 text-sm text-slate-400"
                    role="status"
                  >
                    Loading installations…
                  </div>
                ) : installationsError ? (
                  <div
                    className="rounded-xl border border-rose-300/15 bg-rose-300/[0.05] px-4 py-3 text-sm text-rose-200"
                    role="alert"
                  >
                    {installationsError}
                  </div>
                ) : installations.length ? (
                  <ul className="max-h-64 space-y-2 overflow-y-auto">
                    {installations.map((installation) => (
                      <li
                        key={installation.installationId}
                        className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.06] bg-black/10 px-4 py-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-100">
                            {installation.accountLogin}
                          </p>
                          <p className="mt-1 text-xs text-slate-400">
                            {installation.accountType} ·{" "}
                            {installation.repositoryCount} accessible{" "}
                            {installation.repositoryCount === 1
                              ? "repository"
                              : "repositories"}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <span
                            className={`text-[11px] ${installation.status === "ACTIVE" ? "text-emerald-300" : installation.status === "SUSPENDED" ? "text-amber-300" : "text-slate-500"}`}
                          >
                            {installation.status.toLowerCase()}
                          </span>
                          <a
                            href={installationManageUrl(installation)}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-violet-200/30 hover:bg-white/[0.04]"
                          >
                            Manage
                          </a>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="rounded-xl border border-dashed border-white/10 px-4 py-5 text-sm text-slate-400">
                    No GitHub App installations yet. Connect GitHub above to get
                    started.
                  </div>
                )}
              </div>
              {repositoriesError && (
                <p className="text-xs text-rose-200" role="alert">
                  Repository list: {repositoriesError}
                </p>
              )}
              <p className="text-xs leading-5 text-slate-500">
                Choose one or more repositories from the composer below. Use
                Manage to adjust repository access on GitHub.
              </p>
            </div>
          </section>
        </div>
      )}
      {sidebarProjectPickerOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget)
              setSidebarProjectPickerOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="sidebar-create-project-title"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-[#11141d] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
              <div>
                <h2 id="sidebar-create-project-title" className="text-base font-semibold text-white">
                  Create a project
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Choose a saved GitHub repository to continue.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSidebarProjectPickerOpen(false)}
                aria-label="Close repository picker"
                className="rounded-lg px-2 py-1 text-lg text-slate-500 hover:bg-white/[0.06] hover:text-white"
              >
                ×
              </button>
            </div>
            <div className="max-h-[min(60vh,420px)] overflow-y-auto p-2">
              {repositoriesLoading ? (
                <p className="px-3 py-4 text-sm text-slate-400" role="status">
                  Loading repositories…
                </p>
              ) : repositoriesError ? (
                <p className="px-3 py-4 text-sm text-rose-200" role="alert">
                  {repositoriesError}
                </p>
              ) : repositories.length ? (
                repositories.map((repository) => (
                  <button
                    key={repository.id}
                    type="button"
                    onClick={() => {
                      setSidebarProjectPickerOpen(false);
                      chooseRepository(repository);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm text-slate-200 transition hover:bg-white/[0.07]"
                  >
                    <RepositoryIcon />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {repositoryName(repository)}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-slate-500">
                        Owned by {repository.owner}
                      </span>
                    </span>
                    <span className="text-[10px] text-slate-500">
                      {repository.visibility}
                    </span>
                  </button>
                ))
              ) : (
                <p className="px-3 py-4 text-sm text-slate-400">
                  No saved GitHub repositories are available.
                </p>
              )}
            </div>
          </section>
        </div>
      )}
      {projectDialogRepository && (
        <CreateProjectDialog
          key={projectDialogRepository.id}
          repository={projectDialogRepository}
          onClose={() => setProjectDialogRepository(null)}
          onCreated={handleProjectCreated}
        />
      )}
    </div>
  );
}
