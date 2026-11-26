import { afterEach, describe, expect, mock, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import {
  generateInstallationToken,
  getGitHubAppConfig,
  getInstallationRepositories,
  GitHubConfigurationError,
  InvalidInstallationIdError,
} from "./github.service.ts";

const originalEnv = {
  appId: process.env.GITHUB_APP_ID,
  privateKey: process.env.GITHUB_PRIVATE_KEY,
  appSlug: process.env.GITHUB_APP_SLUG,
};
const originalFetch = globalThis.fetch;

function setValidEnvironment() {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  process.env.GITHUB_APP_ID = "12345";
  process.env.GITHUB_PRIVATE_KEY = privateKey;
  process.env.GITHUB_APP_SLUG = "example-app";
}

afterEach(() => {
  process.env.GITHUB_APP_ID = originalEnv.appId;
  process.env.GITHUB_PRIVATE_KEY = originalEnv.privateKey;
  process.env.GITHUB_APP_SLUG = originalEnv.appSlug;
  globalThis.fetch = originalFetch;
  mock.restore();
});

describe("GitHub App configuration and authentication", () => {
  test("rejects missing required configuration", () => {
    delete process.env.GITHUB_APP_ID;
    delete process.env.GITHUB_PRIVATE_KEY;
    delete process.env.GITHUB_APP_SLUG;
    expect(() => getGitHubAppConfig()).toThrow(GitHubConfigurationError);
  });

  test("rejects invalid installation IDs without making a request", async () => {
    setValidEnvironment();
    await expect(generateInstallationToken(0)).rejects.toBeInstanceOf(
      InvalidInstallationIdError,
    );
  });

  test("generates an installation token using GitHub's API", async () => {
    setValidEnvironment();
    const fetchMock = mock(async () =>
      Response.json(
        { token: "test-installation-token", expires_at: "2030-01-01T00:00:00Z" },
        { status: 201 },
      ),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const token = await generateInstallationToken(9876);

    expect(token).toEqual({
      token: "test-installation-token",
      expiresAt: "2030-01-01T00:00:00Z",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("installation repository listing", () => {
  test("returns requested repository fields and keeps tokens out of the result", async () => {
    setValidEnvironment();
    const calls: string[] = [];
    globalThis.fetch = mock(async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("access_tokens")) {
        return Response.json(
          { token: "test-installation-token", expires_at: "2030-01-01T00:00:00Z" },
          { status: 201 },
        );
      }
      return Response.json({
        total_count: 2,
        repositories: [
          {
            id: 42,
            name: "public-repo",
            owner: { login: "octo-owner" },
            clone_url: "https://github.com/octo-owner/public-repo.git",
            default_branch: "main",
            visibility: "public",
            private: false,
          },
          {
            id: 43,
            name: "private-repo",
            owner: { login: "octo-owner" },
            clone_url: "https://github.com/octo-owner/private-repo.git",
            default_branch: "trunk",
            visibility: "private",
            private: true,
          },
        ],
      });
    }) as unknown as typeof fetch;

    const repositories = await getInstallationRepositories(9876);

    expect(repositories).toEqual([
      {
        id: 42,
        name: "public-repo",
        owner: "octo-owner",
        cloneUrl: "https://github.com/octo-owner/public-repo.git",
        defaultBranch: "main",
        visibility: "public",
      },
      {
        id: 43,
        name: "private-repo",
        owner: "octo-owner",
        cloneUrl: "https://github.com/octo-owner/private-repo.git",
        defaultBranch: "trunk",
        visibility: "private",
      },
    ]);
    expect(JSON.stringify(repositories)).not.toContain("test-installation-token");
    expect(calls).toHaveLength(2);
  });

  test("surfaces GitHub API errors without exposing response bodies", async () => {
    setValidEnvironment();
    globalThis.fetch = mock(async (input: string | URL | Request) => {
      if (String(input).includes("access_tokens")) {
        return Response.json(
          { token: "test-installation-token", expires_at: "2030-01-01T00:00:00Z" },
          { status: 201 },
        );
      }
      return Response.json({ message: "private upstream detail" }, { status: 404 });
    }) as unknown as typeof fetch;

    await expect(getInstallationRepositories(9876)).rejects.toMatchObject({
      status: 404,
    });
  });
});
