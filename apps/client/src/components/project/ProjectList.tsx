import { useProjects } from "../../hooks/useProjects";

export function ProjectList() {
  const projects = useProjects();
  return (
    <section className="projects-section">
      <div className="section-title"><div><p className="eyebrow">YOUR WORKSPACE</p><h2>Recent projects</h2></div><span>{projects.data?.length ?? 0} projects</span></div>
      {projects.isLoading ? <div className="project-grid">{[1, 2].map((item) => <div className="skeleton h-28" key={item} />)}</div> : projects.isError ? <div className="empty-card">Couldn’t load your projects. Refresh to try again.</div> : projects.data?.length ? (
        <div className="project-grid">{projects.data.map((project) => <article className="project-card" key={project.id}><div className="project-card-icon">{project.source === "GITHUB" ? "⌘" : "▤"}</div><div className="project-card-body"><h3>{project.name}</h3><p>{project.source === "GITHUB" ? `${project.githubRepository?.fullName ?? "GitHub repository"} · ${project.githubBranch}` : "Uploaded folder"}</p></div><time>{new Date(project.createdAt).toLocaleDateString()}</time></article>)}</div>
      ) : <div className="empty-card"><span className="empty-symbol">✳</span><strong>Your next idea starts here</strong><p>Connect a repository or upload a folder to create your first project.</p></div>}
    </section>
  );
}
