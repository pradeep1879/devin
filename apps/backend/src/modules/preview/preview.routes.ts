import { Router, type Request, type Response } from "express";
import { requireAuth } from "../../middleware/require-user";
import { ApiError } from "../../shared/errors/application-error";
import { idSchema } from "../conversations/conversation.validation";
import {
  getPreviewUrl,
  touchPreviewSandbox
} from "./preview.service";

const previewRouter = Router();

function getPreviewParams(req: Request, res: Response) {
  const userId = res.locals.authSession?.user.id;

  if (!userId) {
    throw new ApiError(401, "Authentication required");
  }

  const conversationId = idSchema.safeParse(
    req.params.conversationId
  );

  if (!conversationId.success) {
    throw new ApiError(400, "Invalid conversation ID");
  }

  return {
    userId,
    conversationId: conversationId.data
  };
}


previewRouter.post("/:conversationId/preview", requireAuth, async (req, res) => {
  console.log("Preview endpoint called", req.params);
    const { userId, conversationId } = getPreviewParams(req, res);
    const result = await getPreviewUrl(
      userId,
      conversationId
    );

    res.set("Cache-Control", "no-store");

    res.status(200).json(result);
  }
);


previewRouter.post("/:conversationId/preview/touch", requireAuth, async (req, res) => {
    const { userId, conversationId } = getPreviewParams(req, res);

    await touchPreviewSandbox(userId, conversationId);

    res.status(204).end();
  }
);

export default previewRouter;