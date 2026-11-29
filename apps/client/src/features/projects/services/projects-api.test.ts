import { afterEach, expect, test } from "bun:test";
import type { AxiosAdapter } from "axios";
import { apiClient, getApiErrorMessage } from "../../../lib/api-client";
import type { GitHubRepository } from "../../github/services/github-api";
import {
  buildCreateProjectInput,
  createProject,
  type Project,
} from "./projects-api";

const originalAdapter = apiClient.defaults.adapter;

const repository: GitHubRepository = {
  id: "internal-repository-row-id",
  repositoryId: "github-repository-id",
  name: "cloud-agent",
  owner: "pradeep1879",
  description: null,
  language: "TypeScript",
  defaultBranch: "main",
  fullName: "pradeep1879/cloud-agent",
  htmlUrl: "https://github.com/pradeep1879/cloud-agent",
  isPrivate: false,
  visibility: "public",
  installation: {
    installationId: "installation-id",
    accountLogin: "pradeep1879",
    accountType: "User",
    status: "ACTIVE",
    htmlUrl: null,
  },
};

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter;
});

test("defaults an empty project name to the selected repository name", () => {
  expect(buildCreateProjectInput(repository, "  ", "  ")).toEqual({
    name: "cloud-agent",
    source: "GITHUB",
    githubRepositoryId: "internal-repository-row-id",
    githubBranch: "main",
  });
});

test("trims optional project values and keeps the repository separate", () => {
  expect(
    buildCreateProjectInput(repository, "  Workspace  ", "  Personal tools  "),
  ).toEqual({
    name: "Workspace",
    description: "Personal tools",
    source: "GITHUB",
    githubRepositoryId: "internal-repository-row-id",
    githubBranch: "main",
  });
});

test("posts a project to the versioned API and returns its created record", async () => {
  const project: Project = {
    id: "project-id",
    name: "cloud-agent",
    description: null,
    source: "GITHUB",
    userId: "user-id",
    githubRepositoryId: "internal-repository-row-id",
    githubBranch: "main",
    createdAt: "2026-11-28T00:00:00.000Z",
    updatedAt: "2026-11-28T00:00:00.000Z",
  };
  let sentUrl = "";
  let sentMethod = "";
  let sentBody: unknown;
  const adapter: AxiosAdapter = async (config) => {
    sentUrl = config.url ?? "";
    sentMethod = config.method ?? "";
    sentBody = JSON.parse(String(config.data));
    return {
      data: { success: true, message: "Project created", data: project },
      status: 201,
      statusText: "Created",
      headers: {},
      config,
    };
  };
  apiClient.defaults.adapter = adapter;

  const result = await createProject(
    buildCreateProjectInput(repository, "", ""),
  );

  expect(sentUrl).toBe("/v1/projects");
  expect(sentMethod).toBe("post");
  expect(sentBody).toEqual({
    name: "cloud-agent",
    source: "GITHUB",
    githubRepositoryId: "internal-repository-row-id",
    githubBranch: "main",
  });
  expect(result).toEqual(project);
});

test("shows the API's useful error message", () => {
  const apiError = {
    isAxiosError: true,
    response: { status: 404, data: { message: "Repository is unavailable" } },
  };

  expect(getApiErrorMessage(apiError, "Could not create project")).toBe(
    "Repository is unavailable",
  );
});
