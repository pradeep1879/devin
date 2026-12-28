import { Router } from "express";
import { requireAuth } from "../../middleware/require-user";
import { ApiError } from "../../shared/errors/application-error";
import { idSchema } from "../conversations/conversation.validation";
import { getConversationDiff } from "./diff.service";

const diffRouter = Router();

diffRouter.get("/:conversationId/diff", requireAuth, async (req, res) => {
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

  const result = await getConversationDiff(
    userId,
    conversationId.data
  );

  res.set("Cache-Control", "no-store");

  res.status(200).json(result);
});

export default diffRouter;