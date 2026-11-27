import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { env } from "../../config/env.ts";
import { logger } from "../../config/logger.ts";
import { prisma } from "../../lib/prisma.ts";
import { NotFoundError } from "../../utils/errors.ts";
import { createProjectUpload, createUploadProject, deleteUploadProject, findUserUpload } from "./upload.repository.ts";
import type { validateUploadInput } from "./upload.validation.ts";
import type { UploadedFile } from "./upload.types.ts";

interface UploadServiceOptions {
  database?: typeof prisma;
  uploadDirectory?: string;
}

export async function createUploadedProject(
  userId: string,
  input: ReturnType<typeof validateUploadInput>,
  files: UploadedFile[],
  options: UploadServiceOptions = {},
) {
  const { projectName: normalizedName, paths, size } = input;
  const database = options.database ?? prisma;
  const storageRoot = path.resolve(options.uploadDirectory ?? env.uploadDirectory);
  const project = await createUploadProject(database, userId, normalizedName);
  const directory = path.resolve(storageRoot, project.id);

  try {
    logger.info({ projectId: project.id, fileCount: files.length }, "Folder upload started");
    const metadata = files.map((file, index) => ({ file, relativePath: paths[index]! }));
    for (const { file, relativePath } of metadata) {
      const target = path.resolve(directory, ...relativePath.split("/"));
      assertInside(directory, target);
      await mkdir(path.dirname(target), { recursive: true });
      await rename(file.path, target);
    }
    const upload = await createProjectUpload(
      database,
      project.id,
      normalizedName,
      BigInt(size),
      metadata.map(({ file, relativePath }) => ({
        relativePath,
        size: BigInt(file.size),
        mimeType: file.mimetype || null,
      })),
    );
    logger.info({ projectId: project.id, fileCount: files.length, size }, "Folder upload completed");
    return {
      project: {
        ...project,
        uploads: [{ ...upload, size: size.toString(), files: upload.files.map((item) => ({ ...item, size: item.size.toString() })) }],
      },
    };
  } catch (error) {
    await cleanupFailedUpload(directory, database, project.id);
    throw error;
  }
}

export async function getUserUpload(userId: string, uploadId: string) {
  const upload = await findUserUpload(userId, uploadId);
  if (!upload) throw new NotFoundError("Upload not found");
  return { ...upload, size: upload.size.toString(), files: upload.files.map((file) => ({ ...file, size: file.size.toString() })) };
}

async function cleanupFailedUpload(directory: string, database: typeof prisma, projectId: string) {
  const results = await Promise.allSettled([
    rm(directory, { recursive: true, force: true }),
    deleteUploadProject(database, projectId),
  ]);
  for (const result of results) {
    if (result.status === "rejected") logger.error({ projectId, errorName: result.reason instanceof Error ? result.reason.name : "UnknownError" }, "Upload rollback cleanup failed");
  }
  logger.warn({ projectId }, "Folder upload failed and was rolled back");
}

function assertInside(root: string, target: string) {
  const relative = path.relative(root, target);
  if (!relative || relative.startsWith(`..${path.sep}`) || relative === ".." || path.isAbsolute(relative)) {
    throw new Error("Upload target escaped its project directory");
  }
}
