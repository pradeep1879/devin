import { prisma } from "../../lib/prisma.ts";
import type { UploadFileRecord } from "./upload.types.ts";

export async function createUploadProject(database: typeof prisma, userId: string, projectName: string) {
  return database.project.create({ data: { name: projectName, source: "UPLOAD", userId } });
}

export async function createProjectUpload(
  database: typeof prisma,
  projectId: string,
  projectName: string,
  size: bigint,
  files: UploadFileRecord[],
) {
  return database.projectUpload.create({
    data: {
      projectId,
      storageKey: projectId,
      originalName: projectName,
      size,
      files: { create: files },
    },
    include: { files: true },
  });
}

export async function deleteUploadProject(database: typeof prisma, projectId: string) {
  return database.project.delete({ where: { id: projectId } });
}

export async function findUserUpload(userId: string, uploadId: string) {
  return prisma.projectUpload.findFirst({
    where: { id: uploadId, project: { userId } },
    include: { files: true },
  });
}
