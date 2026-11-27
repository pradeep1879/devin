import { z } from "zod";
import path from "node:path";
import { BadRequestError, PayloadTooLargeError } from "../../utils/errors.ts";
import type { UploadedFile } from "./upload.types.ts";

export const uploadIdParamsSchema = z.object({ uploadId: z.string().uuid() });
export type UploadIdParams = z.infer<typeof uploadIdParamsSchema>;

const projectNameSchema = z.string().trim().min(1).max(80);
const MAX_UPLOAD_SIZE = 100 * 1024 * 1024;

export function safeRelativePath(input: string) {
  const normalized = input.replace(/\\/g, "/");
  if (!normalized || normalized.startsWith("/") || /^[a-z]:\//i.test(normalized) || normalized.startsWith("//")) {
    throw new BadRequestError("Invalid upload file path");
  }
  const segments = normalized.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === ".." || segment.includes("\0"))) {
    throw new BadRequestError("Invalid upload file path");
  }
  const resolved = path.posix.normalize(normalized);
  if (resolved === "." || resolved.startsWith("../") || path.posix.isAbsolute(resolved)) {
    throw new BadRequestError("Invalid upload file path");
  }
  return resolved;
}

export function validateUploadInput(projectName: string, serializedPaths: string, files: UploadedFile[]) {
  const parsedName = projectNameSchema.safeParse(projectName);
  if (!parsedName.success) throw new BadRequestError("Project name must be between 1 and 80 characters");
  if (!Array.isArray(files) || files.length === 0 || files.length > 200) {
    throw new BadRequestError("Upload must contain between 1 and 200 files");
  }
  let submittedPaths: unknown;
  try {
    submittedPaths = JSON.parse(serializedPaths);
  } catch {
    throw new BadRequestError("Invalid upload file paths");
  }
  if (!Array.isArray(submittedPaths) || submittedPaths.length !== files.length || !submittedPaths.every((item) => typeof item === "string")) {
    throw new BadRequestError("Upload file paths do not match the uploaded files");
  }
  const paths = submittedPaths.map((item) => safeRelativePath(item));
  if (new Set(paths).size !== paths.length) throw new BadRequestError("Upload contains duplicate file paths");
  const size = files.reduce((total, file) => total + file.size, 0);
  if (files.some((file) => !Number.isFinite(file.size) || file.size < 0) || size > MAX_UPLOAD_SIZE) {
    throw new PayloadTooLargeError("Upload exceeds the 100 MB total limit");
  }
  return { projectName: parsedName.data, paths, size };
}
