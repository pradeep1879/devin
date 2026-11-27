export interface GitHubRepository {
  id: string;
  name: string;
  owner: string;
  fullName: string;
  cloneUrl: string;
  htmlUrl: string;
  description: string | null;
  language: string | null;
  defaultBranch: string | null;
  visibility: string;
}

export interface GitHubInstallation {
  installationId: string;
  accountId: string;
  accountLogin: string;
  accountType: string;
  repositorySelection: string;
}

export interface GitHubBranch {
  name: string;
  commit: string;
}

export interface Project {
  id: string;
  name: string;
  source: "GITHUB" | "UPLOAD";
  githubBranch: string | null;
  githubRepository?: GitHubRepository | null;
  createdAt: string;
}
