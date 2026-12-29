import { useState } from "react";
import { ExternalLink, LockKeyhole, RefreshCw } from "lucide-react";
import { Failure, Loading } from "@/components/ui";
import { GitHubIcon } from "@/components/ui/GitHubIcon";
import { useAccess, useRepositories } from "./hooks";
import type { GitHubInstallation } from "./services/github-api";
function installationManageUrl(installation: GitHubInstallation): string {
  if (installation.htmlUrl?.startsWith("https://github.com/"))
    return installation.htmlUrl;
  if (installation.accountType.toLowerCase() === "organization") {
    return `https://github.com/organizations/${encodeURIComponent(installation.accountLogin)}/settings/installations/${installation.installationId}`;
  }
  return `https://github.com/settings/installations/${installation.installationId}`;
}

export function Repositories({
  choose,
  busy,
}: {
  choose: (id: string) => void;
  busy?: string;
}) {
  const [search, setSearch] = useState("");
  const [visibility, setVisibility] = useState<"private" | "public" | "all">(
    "all",
  );
  const { accounts, connect, sync } = useAccess();
  const repos = useRepositories(search, visibility);
  const disabled = !!busy || sync.isPending || connect.isPending;
  return (
    <div className="stack">
      <Failure error={accounts.error} retry={() => accounts.refetch()} />
      {accounts.isPending && <Loading rows={1} />}
      {accounts.data?.map((a) => (
        <div className="row" key={a.id}>
          <GitHubIcon />
          <strong className="truncate">{a.accountLogin}</strong>
          <small>
            {a.status === "ACTIVE" ? a.repositoryCount + " repos" : a.status}
          </small>
          <a
            className="row ml-auto"
            href={installationManageUrl(a)}
            target="_blank"
            rel="noreferrer"
          >
            Manage <ExternalLink />
          </a>
          <button
            disabled={disabled || a.status !== "ACTIVE"}
            aria-label={"Refresh " + a.accountLogin}
            onClick={() => sync.mutate(Number(a.installationId))}
          >
            <RefreshCw className={sync.isPending ? "animate-spin" : ""} />
          </button>
        </div>
      ))}
      {!accounts.isPending &&
      !accounts.data?.some((a) => a.status === "ACTIVE") ? (
        <p>
          Connect the GitHub App to choose which repositories Cloud Agent can
          access.
        </p>
      ) : null}
      <button disabled={disabled} onClick={() => connect.mutate()}>
        <GitHubIcon />
        {connect.isPending
          ? "Connecting…"
          : accounts.data?.length
            ? "Configure GitHub access"
            : "Connect GitHub"}
      </button>
      <Failure error={sync.error || connect.error} />
      {!!accounts.data?.some((a) => a.status === "ACTIVE") && (
        <>
          <div className="row">
            <input
              aria-label="Search repositories"
              type="search"
              placeholder="Find a repository…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              aria-label="Visibility"
              value={visibility}
              onChange={(e) =>
                setVisibility(e.target.value as typeof visibility)
              }
            >
              <option value="all">All</option>
              <option value="private">Private</option>
              <option value="public">Public</option>
            </select>
          </div>
          <Failure error={repos.error} retry={() => repos.refetch()} />
          <div className="repos">
            {repos.isPending && <Loading />}
            {repos.data?.length === 0 && (
              <p>
                No accessible repositories match. Check filters or manage access
                above.
              </p>
            )}
            {repos.data?.map((r) => (
              <div className="row item" key={r.id}>
                <div className="grow min-w-0">
                  <strong>{r.fullName}</strong>
                  <small className="row">
                    {r.isPrivate && <LockKeyhole />}
                    {r.visibility} · {r.defaultBranch}
                  </small>
                </div>
                <button disabled={disabled} onClick={() => choose(r.id)}>
                  {busy === r.id ? "Importing…" : "Import"}
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
