import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getGitHubRepositories,
  getGitHubInstallations,
  refreshGitHubInstallation,
  startGitHubInstallation,
} from "./services/github-api";
export function useRepositories(
  search = "",
  visibility: "all" | "private" | "public" = "all",
  enabled = true,
) {
  return useQuery({
    queryKey: ["github", "repositories", search, visibility],
    queryFn: ({ signal }) =>
      getGitHubRepositories({ search, visibility }, signal),
    enabled,
  });
}
export function useAccess() {
  const client = useQueryClient();
  const accounts = useQuery({
    queryKey: ["github", "accounts"],
    queryFn: ({ signal }) => getGitHubInstallations(signal),
  });
  const connect = useMutation({
    mutationFn: startGitHubInstallation,
    onSuccess: (url) => window.location.assign(url),
  });
  const sync = useMutation({
    mutationFn: refreshGitHubInstallation,
    onSuccess: () => client.invalidateQueries({ queryKey: ["github"] }),
  });
  return { accounts, connect, sync };
}
