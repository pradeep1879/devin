import { Router } from "express";
import { requireAuth } from "../../middleware/require-user";
import { ApiError } from "../../shared/errors/application-error";
import { idSchema } from "../conversations/conversation.validation";
import { publishConversation } from "./pull-request.service";

const pullRequestRouter = Router();

pullRequestRouter.post("/:conversationId/pr", requireAuth, async (req, res) => {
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

    const result = await publishConversation(
      userId,
      conversationId.data
    );

    res.status(
      result.action === "CREATED" ? 201 : 200
    ).json(result);
  }
);

export default pullRequestRouter;