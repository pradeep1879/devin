import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "../../services/api/client";
import type {
  GitHubBranch,
  GitHubInstallation,
  GitHubRepository,
} from "../../types/api";

export function GitHubConnectPanel() {
  const [search, setSearch] = useState("");
  const [visibility, setVisibility] = useState<"all" | "public" | "private">(
    "all",
  );
  const [installationId, setInstallationId] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [branch, setBranch] = useState("");
  const queryClient = useQueryClient();
  const installations = useQuery({
    queryKey: ["github-installations"],
    queryFn: async () =>
      (
        await api.get<{ installations: GitHubInstallation[] }>(
          "/github/installations",
        )
      ).data.installations,
  });

  useEffect(() => {
    if (!installations.data?.length) {
      setInstallationId("");
      return;
    }
    if (
      !installations.data.some((item) => item.installationId === installationId)
    ) {
      setInstallationId(installations.data[0]!.installationId);
    }
  }, [installations.data, installationId]);

  const repositories = useQuery({
    queryKey: ["github-repositories", installationId],
    queryFn: async () =>
      (
        await api.get<{ repositories: GitHubRepository[] }>(
          "/github/repositories",
          { params: { installationId } },
        )
      ).data.repositories,
    enabled: installationId.length > 0,
  });
  const selected = repositories.data?.find((repo) => repo.id === selectedId);
  const branches = useQuery({
    queryKey: ["github-branches", selectedId],
    queryFn: async () =>
      (
        await api.get<{ branches: GitHubBranch[] }>(
          `/github/repositories/${selectedId}/branches`,
        )
      ).data.branches,
    enabled: selectedId !== null,
  });
  const visible = useMemo(
    () =>
      repositories.data?.filter((repo) => {
        const matchesSearch =
          `${repo.fullName} ${repo.description ?? ""} ${repo.language ?? ""}`
            .toLowerCase()
            .includes(search.toLowerCase());
        const matchesVisibility =
          visibility === "all" || repo.visibility === visibility;
        return matchesSearch && matchesVisibility;
      }) ?? [],
    [repositories.data, search, visibility],
  );
  const connect = useMutation({
    mutationFn: async () =>
      api.post("/github/connect", { repositoryId: String(selectedId), branch }),
    onSuccess: async () => {
      toast.success("Repository connected");
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
  });
  const beginInstall = useMutation({
    mutationFn: async () =>
      (await api.get<{ url: string }>("/github/install")).data.url,
    onSuccess: (url) => {
      window.location.assign(url);
    },
    onError: () => {
      toast.error("Couldn’t start the GitHub connection");
    },
  });

  useEffect(() => {
    if (
      branches.data?.length &&
      !branches.data.some((item) => item.name === branch)
    ) {
      setBranch(
        selected?.defaultBranch &&
          branches.data.some((item) => item.name === selected.defaultBranch)
          ? selected.defaultBranch
          : branches.data[0]!.name,
      );
    }
  }, [branches.data, branch, selected?.defaultBranch]);

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">SOURCE 01</p>
          <h2>Connect GitHub</h2>
        </div>
        <span className="icon-chip">⌘</span>
      </div>
      {installations.isLoading ? (
        <div className="skeleton h-24" />
      ) : installations.isError ? (
        <div className="error-state">
          <p className="error-text">Couldn’t check GitHub installations.</p>
          <button
            className="text-button"
            onClick={() => void installations.refetch()}
          >
            Retry
          </button>
        </div>
      ) : installations.data?.length ? (
        <>
          <label className="branch-row">
            Connected account
            <select
              aria-label="GitHub installation"
              value={installationId}
              onChange={(event) => {
                setInstallationId(event.target.value);
                setSelectedId(null);
                setBranch("");
              }}
            >
              {installations.data.map((item) => (
                <option key={item.installationId} value={item.installationId}>
                  {item.accountLogin} · {item.accountType}
                </option>
              ))}
            </select>
          </label>
          <p className="connection-pill">
            <span className="status-dot" /> GitHub connected
          </p>
          <div className="repo-controls">
            <label className="search-box">
              <span>⌕</span>
              <input
                aria-label="Search repositories"
                placeholder="Search repositories"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <label className="visibility-filter">
              Visibility
              <select
                aria-label="Filter by visibility"
                value={visibility}
                onChange={(event) =>
                  setVisibility(event.target.value as typeof visibility)
                }
              >
                <option value="all">All</option>
                <option value="public">Public</option>
                <option value="private">Private</option>
              </select>
            </label>
          </div>
          {repositories.isLoading ? (
            <div className="skeleton h-40" />
          ) : repositories.isError ? (
            <div className="error-state">
              <p className="error-text">Couldn’t load repositories.</p>
              <button
                className="text-button"
                onClick={() => void repositories.refetch()}
              >
                Retry
              </button>
            </div>
          ) : visible.length === 0 ? (
            <p className="empty-state">
              {repositories.data?.length
                ? "No repositories match these filters."
                : "No repositories are available to this installation."}
            </p>
          ) : (
            <div className="repo-list">
              {visible.map((repo) => (
                <button
                  className={`repo-row ${selectedId === repo.id ? "selected" : ""}`}
                  key={repo.id}
                  onClick={() => {
                    setSelectedId(repo.id);
                    setBranch("");
                  }}
                >
                  <span className="repo-icon">⑂</span>
                  <span className="repo-text">
                    <strong>{repo.fullName}</strong>
                    <small>
                      {repo.visibility} ·{" "}
                      {repo.defaultBranch ?? "No default branch"}
                      {repo.language ? ` · ${repo.language}` : ""}
                    </small>
                    {repo.description && <small>{repo.description}</small>}
                  </span>
                  <span className="repo-check">
                    {selectedId === repo.id ? "✓" : ""}
                  </span>
                </button>
              ))}
            </div>
          )}
          {selected && (
            <div className="branch-row">
              <label>
                Branch
                <select
                  aria-label="Branch"
                  value={branch}
                  onChange={(event) => setBranch(event.target.value)}
                  disabled={branches.isLoading || !branches.data?.length}
                >
                  <option value="">
                    {branches.isLoading
                      ? "Loading branches…"
                      : "Select a branch"}
                  </option>
                  {branches.data?.map((item) => (
                    <option key={item.name} value={item.name}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="button button-primary"
                disabled={!branch || connect.isPending}
                onClick={() => connect.mutate()}
              >
                {connect.isPending ? "Connecting…" : "Connect Repository"}
              </button>
            </div>
          )}
          {selected && branches.isError && (
            <div className="error-state">
              <p className="error-text">
                Couldn’t load branches for this repository.
              </p>
              <button
                className="text-button"
                onClick={() => void branches.refetch()}
              >
                Retry
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="muted">Install the GitHub App to choose repositories.</p>
      )}
      <button
        className="button button-secondary"
        disabled={beginInstall.isPending}
        onClick={() => beginInstall.mutate()}
      >
        {beginInstall.isPending
          ? "Opening GitHub…"
          : installations.data?.length
            ? "Manage GitHub access"
            : "Connect GitHub"}
        <span>↗</span>
      </button>
    </section>
  );
}
