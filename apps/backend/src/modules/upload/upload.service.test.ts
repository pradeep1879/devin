import { afterEach, describe, expect, mock, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { prisma } from "@repo/db";
import { createUploadedProject } from "./upload.service.ts";
import { safeRelativePath, validateUploadInput } from "./upload.validation.ts";
import { BadRequestError } from "../../utils/errors.ts";

let temporaryDirectory = "";
afterEach(async () => { if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true }); temporaryDirectory = ""; });

describe("folder upload paths", () => {
  test("preserves safe nested file paths and normalizes Windows separators", () => {
    expect(safeRelativePath("src/components/App.tsx")).toBe("src/components/App.tsx");
    expect(safeRelativePath("src\\components\\App.tsx")).toBe("src/components/App.tsx");
  });

  test("rejects traversal, absolute, and empty path segments", () => {
    expect(() => safeRelativePath("../secrets.txt")).toThrow();
    expect(() => safeRelativePath("/etc/passwd")).toThrow();
    expect(() => safeRelativePath("src//main.ts")).toThrow();
    expect(() => safeRelativePath("C:\\secret.txt")).toThrow();
  });

  test("stores files while preserving nested folders", async () => {
    temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "cloud-agent-upload-"));
    const source = path.join(temporaryDirectory, ".incoming", "file-1");
    await mkdir(path.dirname(source), { recursive: true });
    await writeFile(source, "export const ready = true;");
    const project = { id: "project-1", name: "demo", source: "UPLOAD", userId: "user-1", createdAt: new Date(), updatedAt: new Date(), githubRepositoryId: null, githubBranch: null };
    const file = { path: source, size: 26, mimetype: "text/plain" } as Express.Multer.File;
    const database = {
      project: { create: mock(async () => project), delete: mock(async () => project) },
      projectUpload: { create: mock(async () => ({
        id: "upload-1", projectId: project.id, storageKey: project.id, originalName: "demo", size: 26n,
        createdAt: new Date(), files: [{ id: "file-1", uploadId: "upload-1", relativePath: "demo/src/nested/readme.txt", size: 26n, mimeType: "text/plain", createdAt: new Date() }],
      })) },
    } as unknown as typeof prisma;
    const input = validateUploadInput("demo", JSON.stringify(["demo/src/nested/readme.txt"]), [file]);
    const result = await createUploadedProject("user-1", input, [file], { database, uploadDirectory: temporaryDirectory });
    const stored = await readFile(path.join(temporaryDirectory, project.id, "demo/src/nested/readme.txt"), "utf8");
    expect(stored).toContain("ready");
    expect(result.project.uploads[0]?.files[0]?.relativePath).toBe("demo/src/nested/readme.txt");
  });

  test("rejects duplicate paths before project creation", async () => {
    const create = mock(async () => { throw new Error("should not run"); });
    const database = { project: { create } } as unknown as typeof prisma;
    const file = { path: "unused", size: 1, mimetype: "text/plain" } as Express.Multer.File;
    expect(() => validateUploadInput("demo", JSON.stringify(["demo/a.txt", "demo/a.txt"]), [file, file])).toThrow(BadRequestError);
    expect(create).not.toHaveBeenCalled();
  });
});
