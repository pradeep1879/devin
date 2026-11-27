import { randomUUID } from "node:crypto";
import { mkdir, unlink } from "node:fs/promises";
import path from "node:path";
import type { RequestHandler } from "express";
import multer, { MulterError } from "multer";
import { env } from "../../config/env.ts";
import { logger } from "../../config/logger.ts";
import { BadRequestError, PayloadTooLargeError } from "../../utils/errors.ts";
import type { UploadedFile } from "./upload.types.ts";
import { validateUploadInput } from "./upload.validation.ts";

const incomingDirectory = path.join(env.uploadDirectory, ".incoming");
const uploader = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => {
      mkdir(incomingDirectory, { recursive: true }).then(
        () => callback(null, incomingDirectory),
        (error: Error) => callback(error, incomingDirectory),
      );
    },
    filename: (_req, _file, callback) => callback(null, randomUUID()),
  }),
  limits: { files: 200, fileSize: 25 * 1024 * 1024, fields: 2, fieldSize: 16 * 1024 },
});

export const receiveUploadFiles: RequestHandler = (req, res, next) => {
  const contentLength = Number(req.headers["content-length"] ?? 0);
  if (contentLength > 105 * 1024 * 1024) {
    next(new PayloadTooLargeError("Upload exceeds the 100 MB total limit"));
    return;
  }
  uploader.array("files", 200)(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    void cleanupIncomingFiles((req.files ?? []) as UploadedFile[]);
    if (error instanceof MulterError) {
      const tooLarge = error.code === "LIMIT_FILE_SIZE" || error.code === "LIMIT_FILE_COUNT";
      next(tooLarge
        ? new PayloadTooLargeError("Upload exceeds configured file limits")
        : new BadRequestError("Invalid upload request"));
      return;
    }
    next(error);
  });
};

export const validateUploadRequest: RequestHandler = (req, _res, next) => {
  try {
    req.validated = validateUploadInput(
      String(req.body.projectName ?? ""),
      String(req.body.relativePaths ?? ""),
      (req.files ?? []) as UploadedFile[],
    );
    next();
  } catch (error) {
    void cleanupIncomingFiles((req.files ?? []) as UploadedFile[]);
    next(error);
  }
};

export async function cleanupIncomingFiles(files: UploadedFile[]) {
  const results = await Promise.allSettled(files.map((file) => unlink(file.path)));
  for (const result of results) {
    if (result.status === "rejected" && !isMissingFile(result.reason)) {
      logger.warn({ errorName: result.reason instanceof Error ? result.reason.name : "UnknownError" }, "Temporary upload cleanup failed");
    }
  }
}

function isMissingFile(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
