import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  ExternalLink,
  GitBranch,
  LockKeyhole,
  RefreshCw,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { Failure, Loading, Spinner } from "@/components/ui";
import { GitHubIcon } from "@/components/ui/GitHubIcon";
import { useAccess, useRepositories } from "./hooks";
import type { GitHubInstallation } from "./services/github-api";
import { useWorkspace } from "@/layouts/context";

function manage(a: GitHubInstallation) {
  if (a.htmlUrl?.startsWith("https://github.com/")) return a.htmlUrl;
  const org =
    a.accountType.toLowerCase() === "organization"
      ? "/organizations/" + encodeURIComponent(a.accountLogin)
      : "";
  return (
    "https://github.com" + org + "/settings/installations/" + a.installationId
  );
}
export function Repositories({
  choose,
  busy,
}: {
  choose: (id: string) => void;
  busy: boolean;
}) {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [visibility, setVisibility] = useState<"private" | "public" | "all">(
    "all",
  );
  const [selected, setSelected] = useState<string>();
  const { accounts, connect, sync } = useAccess();
  const workspace = useWorkspace();
  const ready = !!accounts.data?.some((a) => a.status === "ACTIVE");
  const repos = useRepositories(q, visibility, ready);
  const disabled = busy || sync.isPending || connect.isPending;
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 180);
    return () => clearTimeout(t);
  }, [search]);
  const repo = repos.data?.find((r) => r.id === selected);
  const existing =
    repo && workspace.projects.find((p) => p.githubRepositoryId === repo.id);
  return (
    <div className="stack repositories">
      {accounts.isPending && <Loading rows={2} />}
      <Failure error={accounts.error} retry={() => accounts.refetch()} />
      {accounts.data?.map((a) => (
        <div className="row installation" key={a.id}>
          <GitHubIcon />
          <div className="grow cut">
            <strong className="cut">{a.accountLogin}</strong>
            <small>
              {a.status === "ACTIVE"
                ? a.repositoryCount +
                  (a.repositoryCount === 1 ? " repository" : " repositories")
                : a.status.toLowerCase()}
            </small>
          </div>
          <a
            className="quiet"
            href={manage(a)}
            target="_blank"
            rel="noreferrer"
          >
            Manage <ExternalLink size={13} />
          </a>
          <button
            className="icon"
            title="Sync repository access"
            disabled={disabled || a.status !== "ACTIVE"}
            aria-label={"Sync " + a.accountLogin}
            onClick={() =>
              sync.mutate(Number(a.installationId), {
                onSuccess: () => toast.success("Repository access updated"),
              })
            }
          >
            <RefreshCw className={sync.isPending ? "spin" : ""} />
          </button>
        </div>
      ))}
      <Failure error={sync.error || connect.error} />
      {!ready && !accounts.isPending && !accounts.error && (
        <div className="empty compact">
          <GitHubIcon />
          <h3>Connect GitHub</h3>
          <p>
            Choose which repositories Cloud Agent can access through the GitHub
            App.
          </p>
        </div>
      )}
      {ready && (
        <>
          <div className="row">
            <label className="input-group grow">
              <Search />
              <input
                type="search"
                aria-label="Search repositories"
                placeholder="Find a repository"
                value={search}
                disabled={busy}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setSelected(undefined);
                }}
              />
            </label>
            <select
              aria-label="Visibility"
              disabled={busy}
              value={visibility}
              onChange={(e) => {
                setVisibility(e.target.value as typeof visibility);
                setSelected(undefined);
              }}
            >
              <option value="all">All repos</option>
              <option value="private">Private</option>
              <option value="public">Public</option>
            </select>
          </div>
          <Failure error={repos.error} retry={() => repos.refetch()} />
          <div className="repos">
            {repos.isPending || q !== search.trim() ? (
              <Loading />
            ) : repos.data?.length === 0 ? (
              <p className="note">
                No matching repositories. Try changing the filter or managing
                access.
              </p>
            ) : (
              repos.data?.map((r) => (
                <button
                  key={r.id}
                  disabled={disabled}
                  className="nav-item repo"
                  aria-pressed={r.id === selected}
                  onClick={() => setSelected(r.id)}
                >
                  <div className="grow cut">
                    <strong className="cut">{r.fullName}</strong>
                    <small className="row">
                      {r.isPrivate && <LockKeyhole />}
                      {r.visibility}{" "}
                      {r.defaultBranch && (
                        <>
                          <GitBranch />
                          {r.defaultBranch}
                        </>
                      )}
                    </small>
                  </div>
                  {selected === r.id && <Check />}
                </button>
              ))
            )}
          </div>
          <button
            className="btn primary full"
            disabled={!repo || disabled}
            onClick={() =>
              existing ? workspace.choose(existing.id) : repo && choose(repo.id)
            }
          >
            {busy ? (
              <>
                <Spinner />
                Importing repository…
              </>
            ) : (
              <>
                {existing ? "Open existing project" : "Import repository"}
                <ArrowRight />
              </>
            )}
          </button>
        </>
      )}
      {!accounts.isPending && (
        <button
          className={ready ? "quiet" : "btn primary"}
          disabled={disabled}
          onClick={() => connect.mutate()}
        >
          {connect.isPending ? <Spinner /> : <GitHubIcon />}
          {ready ? "Configure GitHub access" : "Connect GitHub"}
        </button>
      )}
    </div>
  );
}
