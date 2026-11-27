import { Router } from "express";
import { requireAuth } from "../../middleware/auth.middleware.ts";
import { validate } from "../../middleware/validate.middleware.ts";
import { getUpload, createUpload } from "./upload.controller.ts";
import { receiveUploadFiles, validateUploadRequest } from "./upload.middleware.ts";
import { uploadIdParamsSchema } from "./upload.validation.ts";

export const uploadRouter = Router();

uploadRouter.post("/", requireAuth, receiveUploadFiles, validateUploadRequest, createUpload);
uploadRouter.get("/:uploadId", requireAuth, validate("params", uploadIdParamsSchema, "Invalid upload ID"), getUpload);
