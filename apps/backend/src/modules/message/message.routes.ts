import { Router, type Response } from "express";

import { requireAuth } from "../../middleware/require-user";
import { ApiError } from "../../shared/errors/application-error";

import { sendMessage, getConversationMessages, cancelAgentRun, getRunStatus } from "./message.service";
import { runParams, conversationParams, messageBody } from "./message.validation";
import { enqueueAgentRun } from '@repo/redis'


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

    let dispatch: "EXISTING_RUN" | "ENQUEUED" | "UNCONFIRMED" = "EXISTING_RUN";

    if(result.isNewRun){
      try {
        await enqueueAgentRun({
          runId: result.runId,
          conversationId: params.data.conversationId
        })

        dispatch = "ENQUEUED"
      } catch (error) {
        dispatch = "UNCONFIRMED";

        console.error("Could not confirm agent job", {
          runId: result.runId,
          error: error instanceof Error ? error.name : "UnknownError"
        })
      }
    }

    res.status(201).json({
      ...result,
      dispatch
    });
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
    const params = runParams.safeParse(req.params);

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


messageRouter.get("/:conversationId/runs/:runId", requireAuth, async (req, res) => {
    const params = runParams.safeParse(req.params);

    if (!params.success) {
      throw new ApiError(
        400,
        "Invalid conversation or run ID"
      );
    }

    const { conversationId, runId } = params.data;

    const run = await getRunStatus(
      getUserId(res),
      conversationId,
      runId
    );

    res.status(200).json(run);
  }
);

export default messageRouter;