import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { GitHubConnectPanel } from "../../components/github/GitHubConnectPanel";
import { ProjectList } from "../../components/project/ProjectList";
import { FolderUploadPanel } from "../../components/upload/FolderUploadPanel";

interface Props { userName: string; onSignOut: () => Promise<unknown> }

export function DashboardPage({ userName, onSignOut }: Props) {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  useEffect(() => {
    if (searchParams.get("github") !== "connected") return;
    toast.success("GitHub connected successfully");
    void queryClient.invalidateQueries({ queryKey: ["github-installations"] });
    void queryClient.invalidateQueries({ queryKey: ["github-repositories"] });
    setSearchParams({}, { replace: true });
  }, [queryClient, searchParams, setSearchParams]);

  return (
    <main className="dashboard-shell">
      <header className="topbar"><a href="/" className="wordmark"><span className="brand-mark small">✳</span>cloud<span>agent</span></a><div className="topbar-actions"><span className="avatar">{userName.slice(0, 1).toUpperCase()}</span><span className="user-name">{userName}</span><button className="text-button" onClick={() => void onSignOut()}>Sign out</button></div></header>
      <div className="dashboard-content">
        <section className="welcome-row"><div><p className="eyebrow">PROJECT WORKSPACE</p><h1>Good ideas start somewhere.</h1><p className="muted">Bring in a codebase and start building with your AI agent.</p></div><div className="welcome-art"><span>✳</span><i>⌘</i><b>↗</b></div></section>
        <section className="source-grid"><GitHubConnectPanel /><FolderUploadPanel /></section>
        <ProjectList />
        <footer className="footer-note">Your repositories stay private. Credentials are handled securely by the backend.</footer>
      </div>
    </main>
  );
}
