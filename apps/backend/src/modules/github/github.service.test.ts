import { afterEach, describe, expect, mock, test } from "bun:test";
import { validateGitHubSettings } from "../../config/env.ts";
import { generateInstallationToken, verifyInstallation, GitHubApiError } from "./github.service.ts";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; mock.restore(); });

describe("GitHub App authentication", () => {
  test("rejects missing or malformed app settings", () => {
    expect(() => validateGitHubSettings({ appId: "", privateKey: "", appSlug: "" })).toThrow();
    expect(() => validateGitHubSettings({ appId: "bad", privateKey: "-----BEGIN PRIVATE KEY-----", appSlug: "test" })).toThrow();
  });

  test("generates an installation token", async () => {
    const fetchMock = mock(async () => Response.json({ token: "mock-token", expires_at: "2030-01-01T00:00:00Z" }, { status: 201 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    expect(await generateInstallationToken(9876n)).toEqual({ token: "mock-token", expiresAt: "2030-01-01T00:00:00Z" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("rejects an invalid installation ID before contacting GitHub", async () => {
    await expect(generateInstallationToken(0n)).rejects.toMatchObject({ status: 400 });
  });

  test("verifies an installation using the App API", async () => {
    const fetchMock = mock(async () => Response.json({ id: 9876, account: { id: 54321, login: "octo-owner", type: "Organization" }, repository_selection: "selected" }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    expect(await verifyInstallation(9876n)).toEqual({
      installationId: 9876n, accountId: 54321n, accountLogin: "octo-owner",
      accountType: "Organization", repositorySelection: "selected",
    });
  });

  test("rejects a suspended installation", async () => {
    globalThis.fetch = mock(async () => Response.json({
      id: 9876, account: { id: 54321, login: "octo-owner", type: "Organization" },
      repository_selection: "selected", suspended_at: "2026-11-27T00:00:00Z",
    })) as unknown as typeof fetch;
    await expect(verifyInstallation(9876n)).rejects.toMatchObject({ status: 403 });
  });

  test("does not expose GitHub error response details", async () => {
    globalThis.fetch = mock(async () => Response.json({ message: "sensitive upstream detail" }, { status: 401 })) as unknown as typeof fetch;
    await expect(generateInstallationToken(9876n)).rejects.toMatchObject({ status: 401, message: "GitHub API authentication failed" });
  });
});
