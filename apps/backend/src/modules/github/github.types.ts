export interface VerifiedInstallation {
  installationId: bigint;
  accountId: bigint;
  accountLogin: string;
  accountType: string;
  repositorySelection: string;
}

export interface GitHubRepositoryInfo {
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

export interface GitHubBranch {
  name: string;
  commit: string;
}

export interface InstallationSummary {
  installationId: string;
  accountId: string;
  accountLogin: string;
  accountType: string;
  repositorySelection: string;
  createdAt?: Date;
}
