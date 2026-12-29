import { apiClient } from "@/lib/api-client";
import { path } from "../conversations/api";
type FileChange = {
  path: string;
  status: "ADDED" | "DELETED" | "MODIFIED";
  additions: number | null;
  deletions: number | null;
};
export type Diff = {
  currentCommit: string;
  baseCommit: string;
  filesChanged: number;
  additions: number;
  deletions: number;
  files: FileChange[];
  diff: string;
};
export type PullRequest = {
  prNumber: number;
  prUrl: string;
  action: "CREATED" | "UPDATED" | "NONE";
  status: "OPEN" | "CLOSED" | "MERGED";
};
export const diff = async (id: string, signal: AbortSignal) =>
  (await apiClient.get<Diff>(path(id) + "/diff", { signal })).data;
export const publish = async (id: string) =>
  (await apiClient.post<PullRequest>(path(id) + "/pr")).data;
export function feedback(pr: PullRequest) {
  if (pr.status === "CLOSED")
    return "Pull request closed. No changes published.";
  if (pr.status === "MERGED")
    return "Pull request merged. No changes published.";
  return {
    CREATED: "Pull request created",
    UPDATED: "Pull request updated",
    NONE: "Open pull request is up to date",
  }[pr.action];
}
