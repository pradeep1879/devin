import { createHmac } from "node:crypto";
import { expect, test } from "bun:test";
import { verifyGitHubWebhookSignature } from "../src/modules/github/github.webhook.utils.ts";
import { processGitHubWebhookEvent } from "../src/modules/github/github.webhook.service.ts";

const secret = "phase-two-fixed-test-secret";
const payload = Buffer.from(
  '{"action":"created","installation":{"id":123}}',
  "utf8",
);
const signature = `sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`;

test("accepts a valid GitHub SHA-256 signature over the original bytes", () => {
  expect(verifyGitHubWebhookSignature(payload, signature, secret)).toBe(true);
});

test("rejects incorrect signatures, modified bodies, and malformed headers", () => {
  expect(
    verifyGitHubWebhookSignature(payload, `${signature.slice(0, -1)}0`, secret),
  ).toBe(false);
  expect(
    verifyGitHubWebhookSignature(
      Buffer.from(`${payload.toString()} `),
      signature,
      secret,
    ),
  ).toBe(false);
  expect(verifyGitHubWebhookSignature(payload, "sha256=not-hex", secret)).toBe(
    false,
  );
  expect(verifyGitHubWebhookSignature(payload, undefined, secret)).toBe(false);
});

test("processes supported installation and repository events idempotently", async () => {
  const synchronized: Array<[number, number | undefined, boolean | undefined]> =
    [];
  const statuses: Array<[number, "SUSPENDED" | "DELETED"]> = [];
  const dependencies = {
    synchronizeInstallation: async (
      id: number,
      accountId?: number,
      allowSuspended?: boolean,
    ) => {
      synchronized.push([id, accountId, allowSuspended]);
      return { synchronized: true };
    },
    updateInstallationStatus: async (
      id: number,
      status: "SUSPENDED" | "DELETED",
    ) => {
      statuses.push([id, status]);
    },
  };

  const installPayload = {
    action: "created",
    installation: { id: 123, account: { id: 456 } },
  };
  await processGitHubWebhookEvent("installation", installPayload, dependencies);
  await processGitHubWebhookEvent("installation", installPayload, dependencies);
  await processGitHubWebhookEvent(
    "installation",
    { ...installPayload, action: "unsuspend" },
    dependencies,
  );
  await processGitHubWebhookEvent(
    "installation",
    { ...installPayload, action: "suspend" },
    dependencies,
  );
  await processGitHubWebhookEvent(
    "installation",
    { ...installPayload, action: "deleted" },
    dependencies,
  );
  await processGitHubWebhookEvent(
    "installation_repositories",
    { ...installPayload, action: "added" },
    dependencies,
  );
  await processGitHubWebhookEvent(
    "installation_repositories",
    { ...installPayload, action: "removed" },
    dependencies,
  );
  await processGitHubWebhookEvent("unknown", installPayload, dependencies);

  expect(synchronized).toEqual([
    [123, 456, undefined],
    [123, 456, undefined],
    [123, 456, true],
    [123, 456, undefined],
    [123, 456, undefined],
  ]);
  expect(statuses).toEqual([
    [123, "SUSPENDED"],
    [123, "DELETED"],
  ]);
});
