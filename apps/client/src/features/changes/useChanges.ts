import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRepositories } from "../github/hooks";
import { threadKey, listKey } from "../conversations/hooks";
import type { Conversation } from "../conversations/api";
import type { Project } from "../projects/services/projects-api";
import { diff, publish } from "./service";

export function useChanges(c: Conversation, p: Project, blocked: boolean) {
  const client = useQueryClient();
  const changes = useQuery({
    queryKey: [...threadKey(c.id), "diff", c.currentCommit],
    queryFn: ({ signal }) => diff(c.id, signal),
  });
  const access = useRepositories("", "all", p.source === "GITHUB");
  const pr = useMutation({
    mutationKey: ["publish", c.id],
    mutationFn: () => publish(c.id),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: threadKey(c.id), exact: true });
      void client.invalidateQueries({ queryKey: listKey(c.projectId) });
    },
  });
  function disabledReason() {
    if (p.source !== "GITHUB")
      return "Only GitHub projects can publish pull requests.";
    if (c.activeRunId) return "Wait for the agent to finish.";
    if (blocked) return "A request is in progress.";
    if (
      !c.currentCommit ||
      !c.baseCommit ||
      c.currentCommit === c.baseCommit ||
      changes.data?.filesChanged === 0
    )
      return "No saved changes to publish.";
    if (changes.isError) return "Retry loading the diff before publishing.";
    if (
      changes.isFetching ||
      changes.isPending ||
      access.isPending ||
      access.isFetching
    )
      return "Checking saved changes and repository access…";
    if (
      access.isError ||
      !access.data?.some((r) => r.id === p.githubRepositoryId)
    )
      return "Repository access unavailable. Check GitHub repositories in the sidebar.";
  }
  return { changes, access, reason: disabledReason(), pr };
}
