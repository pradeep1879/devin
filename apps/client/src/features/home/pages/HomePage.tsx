import {
  Bug,
  CodeXml,
  FilePlus2,
  FolderPlus,
  GitBranch,
  Map,
  PanelsTopLeft,
  Plus,
  Terminal,
} from "lucide-react";
import { NavToggle } from "@/layouts/Shell";
import { useWorkspace } from "@/layouts/context";
import { Blueprint } from "@/components/ui/Blueprint";
import { ProjectIcon } from "@/layouts/Sidebar";
import { Composer } from "../../conversations/Composer";
import { useStart } from "../../conversations/useStart";
import { ProjectForm } from "../../projects/components/CreateProjectDialog";
import type { Project } from "../../projects/services/projects-api";
import { Recent } from "../Recent";

export function HomePage() {
  const { project, openProject } = useWorkspace();
  if (!project)
    return (
      <>
        <header className="bar">
          <NavToggle />
          <FolderPlus />
          Workspace setup
        </header>
        <div className="frame center">
          <div className="welcome">
            <div className="welcome-art">
              <Blueprint />
            </div>
            <div className="setup-form stack">
              <h1>Create your first project</h1>
              <p>
                Start from scratch or bring a repository from GitHub. Each
                conversation gets its own Git branch.
              </p>
              <ProjectForm />
            </div>
          </div>
        </div>
      </>
    );
  return (
    <>
      <header className="bar">
        <NavToggle />
        <ProjectIcon project={project} />
        <strong title={project.name} className="cut">
          {project.name}
        </strong>
        {project.githubBranch && (
          <span className="branch row">
            <GitBranch size={14} />
            <code className="cut">{project.githubBranch}</code>
          </span>
        )}
        <button className="btn small push" onClick={() => openProject()}>
          <Plus />
          New project
        </button>
      </header>
      <div className="frame">
        <ProjectHome project={project} key={project.id} />
      </div>
    </>
  );
}
function ProjectHome({ project }: { project: Project }) {
  const run = useStart(project.id);
  const imported = project.source === "GITHUB";
  const ideas = imported
    ? [
        {
          icon: Map,
          name: "Explore codebase",
          text: "Walk me through this project’s structure, entry points and how to run it.",
        },
        {
          icon: Bug,
          name: "Fix a bug",
          text: "Investigate and fix this bug. Add a regression test for it.\n\n",
        },
        {
          icon: FilePlus2,
          name: "Add a feature",
          text: "Implement this feature using the existing conventions and verify it works.\n\n",
        },
      ]
    : [
        {
          icon: PanelsTopLeft,
          name: "Web app",
          text: "Create a responsive web app in the project root using React and Vite. The app should ",
        },
        {
          icon: CodeXml,
          name: "Landing page",
          text: "Build a responsive landing page in the project root for ",
        },
        {
          icon: Terminal,
          name: "CLI tool",
          text: "Build and test a command-line tool that ",
        },
      ];
  return (
    <section className="home">
      <div className="start">
        <h1>What should we build?</h1>
        <Composer
          run={run}
          branch={project.githubBranch ? "From " + project.githubBranch : null}
        />
        <div className="ideas">
          {ideas.map(({ name, icon: Icon, text }) => (
            <button
              className="quiet"
              disabled={!!run.draft.trim() || run.sending}
              key={name}
              onClick={() => {
                run.setDraft(text);
                document.getElementById("task-input")?.focus();
              }}
            >
              <Icon />
              {name}
            </button>
          ))}
        </div>
      </div>
      <Recent />
    </section>
  );
}
