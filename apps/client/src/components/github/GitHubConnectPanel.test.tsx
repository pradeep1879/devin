import { afterEach, expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";

const get = mock(async (url: string) => {
  if (url.endsWith("/github/installations")) return { data: { installations: [{ installationId: "123", accountId: "456", accountLogin: "octo", accountType: "User", repositorySelection: "selected" }] } };
  if (url.endsWith("/github/repositories")) return { data: { repositories: [{ id: "42", name: "cloud-agent", owner: "octo", fullName: "octo/cloud-agent", cloneUrl: "clone", htmlUrl: "repo", description: "An agent workspace", language: "TypeScript", defaultBranch: "main", visibility: "private" }] } };
  return { data: { branches: [{ name: "main", commit: "abc" }, { name: "dev", commit: "def" }] } };
});
const post = mock(async () => ({ data: { project: { id: "project-1" } } }));
mock.module("../../services/api/client", () => ({ api: { get, post } }));
const { GitHubConnectPanel } = await import("./GitHubConnectPanel");

afterEach(() => { cleanup(); get.mockClear(); post.mockClear(); });

test("searches repositories, selects a branch, and connects the repository", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(createElement(QueryClientProvider, { client }, createElement(GitHubConnectPanel)));
  await screen.findByText("octo/cloud-agent");
  expect(screen.getByText("An agent workspace")).toBeTruthy();
  await user.selectOptions(screen.getByRole("combobox", { name: "Filter by visibility" }), "public");
  expect(await screen.findByText("No repositories match these filters.")).toBeTruthy();
  await user.selectOptions(screen.getByRole("combobox", { name: "Filter by visibility" }), "all");
  await screen.findByText("octo/cloud-agent");
  const search = screen.getByRole("textbox", { name: "Search repositories" });
  await user.type(search, "missing");
  expect(await screen.findByText("No repositories match these filters.")).toBeTruthy();
  await user.clear(search);
  await user.type(search, "cloud");
  await user.click(await screen.findByText("octo/cloud-agent"));
  await waitFor(() => expect((screen.getByRole("combobox", { name: "Branch" }) as HTMLSelectElement).value).toBe("main"));
  await user.selectOptions(screen.getByRole("combobox", { name: "Branch" }), "dev");
  await user.click(screen.getByRole("button", { name: "Connect Repository" }));
  await waitFor(() => expect(post).toHaveBeenCalledWith("/github/connect", { repositoryId: "42", branch: "dev" }));
  expect(get).toHaveBeenCalled();
});
