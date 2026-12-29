import { test, expect, afterEach } from "bun:test";
import { apiClient, getApiErrorMessage } from "@/lib/api-client";
import { createProject, getProjects, getProject } from "./projects-api";
const original = apiClient.defaults.adapter;
afterEach(() => {
  apiClient.defaults.adapter = original;
});
test("uses direct records and internal UUID for import", async () => {
  const calls: unknown[] = [];
  const record = {
    id: "one",
    name: "a",
    source: "EMPTY" as const,
    githubRepositoryId: null,
    githubBranch: null,
    currentCommit: null,
    updatedAt: "",
  };
  apiClient.defaults.adapter = async (config) => {
    calls.push([
      apiClient.getUri(config),
      config.method,
      config.data && JSON.parse(config.data),
    ]);
    return {
      config,
      data:
        config.method === "get" && config.url === "/v1/projects"
          ? [record]
          : record,
      status: 200,
      statusText: "OK",
      headers: {},
    };
  };
  const signal = new AbortController().signal;
  expect(await createProject({ name: "  a  " })).toEqual(record);
  expect(await createProject({ repositoryId: "internal" })).toEqual(record);
  expect(await getProjects({ signal })).toEqual([record]);
  expect(await getProject("one", signal)).toEqual(record);
  expect(calls).toEqual([
    ["/api/v1/projects", "post", { name: "a" }],
    ["/api/v1/projects/import", "post", { repositoryId: "internal" }],
    ["/api/v1/projects", "get", undefined],
    ["/api/v1/projects/one", "get", undefined],
  ]);
});
test("surfaces API messages", () => {
  expect(
    getApiErrorMessage(
      { isAxiosError: true, response: { data: { message: "Access lost" } } },
      "fallback",
    ),
  ).toBe("Access lost");
});
