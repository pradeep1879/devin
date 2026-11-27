import { describe, expect, test } from "bun:test";
import { createGitHubProjectSchema } from "./project.validation.ts";

describe("GitHub project validation", () => {
  test("requires a repository ID and branch", () => {
    expect(createGitHubProjectSchema.safeParse({}).success).toBe(false);
    expect(createGitHubProjectSchema.safeParse({ repositoryId: "1", branch: "main" }).success).toBe(true);
  });

  test("rejects IDs outside the signed database range", () => {
    expect(createGitHubProjectSchema.safeParse({ repositoryId: "9223372036854775808", branch: "main" }).success).toBe(false);
  });
});
