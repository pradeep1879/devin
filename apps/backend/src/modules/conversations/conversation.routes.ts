import { Router } from "express";
import { requireAuth } from "../../http/middleware/require-user.ts";
import {
  createConversationController,
  getConversationController,
  listMessagesController,
  listConversationsController,
  submitMessageController,
} from "./conversation.controller.ts";

export const conversationRouter = Router({ mergeParams: true });

conversationRouter.post("/", requireAuth, createConversationController);
conversationRouter.get("/", requireAuth, listConversationsController);

// the collection routes above inherit projectId from the project router.
// these routes mount independently at /api/v1/conversations.
export const conversationDetailsRouter = Router();
conversationDetailsRouter.get(
  "/:conversationId",
  requireAuth,
  getConversationController,
);
conversationDetailsRouter.get(
  "/:conversationId/messages",
  requireAuth,
  listMessagesController,
);
conversationDetailsRouter.post(
  "/:conversationId/messages",
  requireAuth,
  submitMessageController,
);
