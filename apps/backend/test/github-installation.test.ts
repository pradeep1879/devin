import { expect, test } from "bun:test";
import {
  completeGitHubInstallation,
  consumeInstallationState,
  createInstallationState,
  fetchInstallationRepositories,
  isValidInstallationState,
} from "../src/modules/github/github.installation.service.ts";
import {
  saveGitHubInstallation,
  serializeUserGitHubInstallation,
} from "../src/modules/github/github.installation.repository.ts";
import { refreshUserGitHubInstallation } from "../src/modules/github/github.installation.service.ts";
import { redirectGitHubSetupCallbackController } from "../src/modules/github/github.webhook.controller.ts";
import type { Request, Response } from "express";
import type {
  GitHubInstallation,
  GitHubRepository,
} from "../src/modules/github/github.installation.repository.ts";

const state = "a".repeat(64);
const installation = { id: 123 } as GitHubInstallation;
const repositories = [{ id: 456 }] as GitHubRepository[];

test("stores a cryptographically sized state with expiry and consumes it once", async () => {
  const values = new Map<string, string>();
  let expiry: number | undefined;
  const store = {
    async set(key: string, value: string, options: { ex: number }) {
      values.set(key, value);
      expiry = options.ex;
    },
    async getdel<T>(key: string) {
      const value = values.get(key) ?? null;
      values.delete(key);
      return value as T | null;
    },
  };
  const generated = await createInstallationState("user-1", {
    stateStore: store,
    createToken: () => state,
  });

  expect(generated.state).toBe(state);
  expect(generated.installationUrl).toContain(encodeURIComponent(state));
  expect(expiry).toBe(600);
  expect(await consumeInstallationState(state, store)).toBe("user-1");
  expect(await consumeInstallationState(state, store)).toBeNull();
  expect(isValidInstallationState("short")).toBe(false);
});

test("accepts both fresh install and update callbacks and blocks ownership transfer", async () => {
  const actions: string[] = [];
  const dependencies = {
    consumeState: async () => "user-1",
    getInstallation: async () => installation,
    getRepositories: async () => repositories,
    persistInstallation: async (userId: string) => {
      actions.push(userId);
      return { installationId: 123n, userId };
    },
  };

  for (const action of ["install", "update"] as const) {
    const result = await completeGitHubInstallation(
      123,
      action,
      state,
      dependencies,
    );
    expect(result.setupAction).toBe(action);
    expect(result.repositoryCount).toBe(1);
  }
  expect(actions).toEqual(["user-1", "user-1"]);

  await expect(
    completeGitHubInstallation(123, "install", state, {
      ...dependencies,
      persistInstallation: async () => ({
        installationId: 123n,
        userId: "another-user",
      }),
    }),
  ).rejects.toThrow("already belongs to another user");
});

test("rejects invalid or expired installation state before GitHub API access", async () => {
  let apiCalled = false;
  await expect(
    completeGitHubInstallation(123, "install", "invalid", {
      consumeState: async () => "user-1",
      getInstallation: async () => {
        apiCalled = true;
        return installation;
      },
      getRepositories: async () => repositories,
      persistInstallation: async () => ({
        installationId: 123n,
        userId: "user-1",
      }),
    }),
  ).rejects.toThrow("Invalid or expired");
  expect(apiCalled).toBe(false);
});

test("fetches repositories from every installation API page", async () => {
  const first = { id: 456 } as GitHubRepository;
  const second = { id: 789 } as GitHubRepository;
  const client = {
    paginate: {
      iterator: async function* () {
        // Octokit normalizes paginated list endpoints to arrays in page.data.
        yield { data: [first] };
        yield { data: [second] };
      },
    },
  };
  const result = await fetchInstallationRepositories(123, {
    getClient: async () => client as never,
  });

  expect(result).toEqual([first, second]);
});

test("installation persistence surfaces repository failures so the transaction rolls back", async () => {
  let storedInstallations = 0;
  let rolledBack = false;
  const database = {
    async $transaction(work: (tx: never) => Promise<unknown>) {
      try {
        return await work({
          githubInstallation: {
            findUnique: async () => null,
            upsert: async () => {
              storedInstallations += 1;
              return { id: "installation-row", userId: "user-1" };
            },
          },
          githubRepository: {
            upsert: async () => {
              throw new Error("repository write failed");
            },
            updateMany: async () => ({ count: 0 }),
          },
        } as never);
      } catch (error) {
        storedInstallations = 0;
        rolledBack = true;
        throw error;
      }
    },
  };
  const fullInstallation = {
    id: 123,
    account: { id: 456, login: "octocat", type: "User" },
    repository_selection: "selected",
  } as unknown as GitHubInstallation;
  const fullRepository = {
    id: 789,
    name: "example",
    owner: { login: "octocat" },
    full_name: "octocat/example",
    html_url: "https://github.com/octocat/example",
    clone_url: "https://github.com/octocat/example.git",
    private: false,
    visibility: "public",
  } as unknown as GitHubRepository;

  await expect(
    saveGitHubInstallation(
      "user-1",
      fullInstallation,
      [fullRepository],
      database as never,
    ),
  ).rejects.toThrow("repository write failed");
  expect(rolledBack).toBe(true);
  expect(storedInstallations).toBe(0);
});

test("redirects GitHub's GET update callback to the client setup page", async () => {
  let redirect: { status: number; url: string } | undefined;
  const request = {
    query: { installation_id: "123", setup_action: "update" },
  } as unknown as Request;
  const response = {
    redirect: (status: number, url: string) => {
      redirect = { status, url };
    },
  } as unknown as Response;

  await redirectGitHubSetupCallbackController(request, response, (error) => {
    if (error) throw error;
  });

  expect(redirect?.status).toBe(302);
  const destination = new URL(redirect?.url ?? "http://invalid");
  expect(destination.pathname).toBe("/github/setup");
  expect(destination.searchParams.get("installation_id")).toBe("123");
  expect(destination.searchParams.get("setup_action")).toBe("update");
  expect(destination.searchParams.has("state")).toBe(false);
});

test("refreshes only an active installation already owned by the signed-in user", async () => {
  let fetched = false;
  const result = await refreshUserGitHubInstallation("user-1", 123, {
    findInstallation: async () =>
      ({
        id: "installation-row",
        userId: "user-1",
        accountId: 456n,
        status: "ACTIVE",
      }) as never,
    getInstallation: async () => {
      fetched = true;
      return {
        id: 123,
        account: { id: 456, login: "octocat", type: "User" },
      } as unknown as GitHubInstallation;
    },
    getRepositories: async () => repositories,
    persistInstallation: async () => ({
      installationId: 123n,
      userId: "user-1",
    }),
  });

  expect(fetched).toBe(true);
  expect(result.repositoryCount).toBe(1);
  await expect(
    refreshUserGitHubInstallation("another-user", 123, {
      findInstallation: async () =>
        ({
          id: "installation-row",
          userId: "user-1",
          accountId: 456n,
          status: "ACTIVE",
        }) as never,
    }),
  ).rejects.toThrow("not found");
});

test("serializes installation BigInt IDs before returning JSON", () => {
  const result = serializeUserGitHubInstallation({
    id: "installation-row",
    accountId: 456n,
    installationId: 123n,
    repositories: [{ id: "repository-row" }],
    accountLogin: "octocat",
    accountType: "User",
    repositorySelection: "selected",
    status: "ACTIVE",
    htmlUrl: null,
  });

  expect(result.accountId).toBe("456");
  expect(result.installationId).toBe("123");
  expect(result.repositoryCount).toBe(1);
  expect(() => JSON.stringify(result)).not.toThrow();
});
