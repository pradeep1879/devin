import { Router, type Response } from "express";

import { requireAuth } from "../../http/middleware/require-user";
import { ApiError } from "../../shared/errors/application-error";

import { sendMessage, getConversationMessages, cancelAgentRun } from "./message.service";
import { cancelParams, conversationParams, messageBody } from "./message.validation";

const messageRouter = Router();



function getUserId(res: Response): string {
  const userId = res.locals.authSession?.user.id;

  if (!userId) {
    throw new ApiError(401, "Authentication required");
  }

  return userId;
}


messageRouter.post("/:conversationId/messages", requireAuth, async (req, res) => {
    const params = conversationParams.safeParse(req.params);
    const body = messageBody.safeParse(req.body);

    if (!params.success) {
      throw new ApiError(400, "Invalid conversation ID");
    }

    if (!body.success) {
      throw new ApiError(400, "Message content is required");
    }

    const result = await sendMessage(
      getUserId(res),
      params.data.conversationId,
      body.data.content
    );

    res.status(201).json(result);
  }
);


messageRouter.get("/:conversationId/messages", requireAuth, async (req, res) => {
    const params = conversationParams.safeParse(req.params);

    if (!params.success) {
      throw new ApiError(400, "Invalid conversation ID");
    }

    const messages = await getConversationMessages(
      getUserId(res),
      params.data.conversationId
    );

    res.status(200).json(messages);
  }
);

messageRouter.post("/:conversationId/runs/:runId/cancel", requireAuth, async (req, res) => {
    const params = cancelParams.safeParse(req.params);

    if (!params.success) {
      throw new ApiError(
        400,
        "Invalid conversation or run ID"
      );
    }

    const { conversationId, runId } = params.data;

    const run = await cancelAgentRun(
      getUserId(res),
      conversationId,
      runId
    );

    res.status(
      run.status === "RUNNING" ? 202 : 200
    ).json(run);
  }
);

export default messageRouter;