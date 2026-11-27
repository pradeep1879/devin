import type { RequestHandler } from "express";
import { authenticatedUser } from "../../middleware/auth.middleware.ts";
import { cleanupIncomingFiles } from "./upload.middleware.ts";
import { createUploadedProject, getUserUpload } from "./upload.service.ts";
import type { UploadIdParams, validateUploadInput } from "./upload.validation.ts";
import type { UploadedFile } from "./upload.types.ts";

export const createUpload: RequestHandler = async (req, res) => {
  const files = (req.files ?? []) as UploadedFile[];
  try {
    const input = req.validated as ReturnType<typeof validateUploadInput>;
    const result = await createUploadedProject(authenticatedUser(req).id, input, files);
    res.status(201).json(result);
  } finally {
    await cleanupIncomingFiles(files);
  }
};

export const getUpload: RequestHandler = async (req, res) => {
  const { uploadId } = req.validated as UploadIdParams;
  const upload = await getUserUpload(authenticatedUser(req).id, uploadId);
  res.json({ upload });
};
