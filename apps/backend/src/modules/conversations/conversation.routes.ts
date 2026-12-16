import { Router } from "express";
import type { ErrorRequestHandler } from "express";
import { z } from "zod";

import { requireAuth } from "../../http/middleware/require-user";

import {
  createConversation,
  getProjectConversations,
  getConversationById,
  updateConversation,
  ConversationNotFoundError,
} from "./conversation.service";

import { ProjectNotFoundError } from "../project/project.service";
import { createConversationSchema, idSchema, updateConversationSchema } from "./conversation.validation";

const conversationRouter = Router();

conversationRouter.use(requireAuth);



conversationRouter.post(
  "/projects/:projectId/conversations",
  async (req, res) => {
    const userId = res.locals.authSession?.user.id;

    const projectId = idSchema.safeParse(
      req.params.projectId
    );

    const body = createConversationSchema.safeParse(
      req.body ?? {}
    );

    if (!projectId.success || !body.success) {
      return res.status(400).json({
        message: "Invalid conversation input",
      });
    }

    const conversation = await createConversation(
      userId!,
      projectId.data,
      body.data.title
    );

    return res.status(201).json(conversation);
  }
);


conversationRouter.get(
  "/projects/:projectId/conversations",
  async (req, res) => {
    const userId = res.locals.authSession?.user.id;

    const parsed = idSchema.safeParse(
      req.params.projectId
    );

    if (!parsed.success) {
      return res.status(400).json({
        message: "Invalid project ID",
      });
    }

    const conversations = await getProjectConversations(
      userId!,
      parsed.data
    );

    return res.status(200).json(conversations);
  }
);



conversationRouter.get(
  "/conversations/:conversationId",
  async (req, res) => {
    const userId = res.locals.authSession?.user.id;

    const parsed = idSchema.safeParse(
      req.params.conversationId
    );

    if (!parsed.success) {
      return res.status(400).json({
        message: "Invalid conversation ID",
      });
    }

    const conversation = await getConversationById(
      userId!,
      parsed.data
    );

    return res.status(200).json(conversation);
  }
);


conversationRouter.patch(
  "/conversations/:conversationId",
  async (req, res) => {
    const userId = res.locals.authSession?.user.id;

    const conversationId = idSchema.safeParse(
      req.params.conversationId
    );

    const body = updateConversationSchema.safeParse(
      req.body
    );

    if (!conversationId.success || !body.success) {
      return res.status(400).json({
        message: "Invalid conversation input",
      });
    }

    const conversation = await updateConversation(
      userId!,
      conversationId.data,
      body.data.title
    );

    return res.status(200).json(conversation);
  }
);


const handleConversationError: ErrorRequestHandler = (error,req,res,next) => {
  if (res.headersSent) {
    return next(error);
  }

  if (
    error instanceof ConversationNotFoundError ||
    error instanceof ProjectNotFoundError
  ) {
    res.status(404).json({
      message: error.message,
    });

    return;
  }

  next(error);
};

conversationRouter.use(handleConversationError);

export default conversationRouter;