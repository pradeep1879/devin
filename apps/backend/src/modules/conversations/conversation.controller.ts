import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../../shared/errors/application-error.ts";
import {
  createConversation,
  getConversationById,
  listConversationMessages,
  listConversations,
  submitConversationMessage,
} from "./conversation.service.ts";
import {
  conversationIdSchema,
  createConversationSchema,
  listConversationsSchema,
  listMessagesSchema,
  projectIdSchema,
  submitMessageSchema,
} from "./conversation.validation.ts";

export async function createConversationController(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  try {
    const userId = response.locals.authSession?.user.id;
    if (!userId) {
      throw new ApiError(401, "Authentication required");
    }

    const projectId = projectIdSchema.safeParse(request.params.projectId);
    if (!projectId.success) {
      throw new ApiError(400, "Invalid project ID");
    }

    const input = createConversationSchema.safeParse(request.body);
    if (!input.success) {
      throw new ApiError(
        400,
        input.error.issues[0]?.message ?? "Invalid conversation details",
      );
    }

    const conversation = await createConversation(
      userId,
      projectId.data,
      input.data,
    );

    response.status(201).json({
      success: true,
      message: "Conversation created successfully",
      data: conversation,
    });
  } catch (error) {
    next(error);
  }
}

export async function listConversationsController(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  try {
    const userId = response.locals.authSession?.user.id;
    if (!userId) {
      throw new ApiError(401, "Authentication required");
    }

    const projectId = projectIdSchema.safeParse(request.params.projectId);
    if (!projectId.success) {
      throw new ApiError(400, "Invalid project ID");
    }

    const input = listConversationsSchema.safeParse(request.query);
    if (!input.success) {
      throw new ApiError(
        400,
        input.error.issues[0]?.message ?? "Invalid pagination parameters",
      );
    }

    const result = await listConversations(userId, projectId.data, {
      limit: input.data.limit ?? 20,
      ...(input.data.cursor ? { cursor: input.data.cursor } : {}),
    });

    response.status(200).json({
      success: true,
      message: "Conversations fetched successfully",
      data: result.conversations,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
}

export async function getConversationController(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  try {
    const userId = response.locals.authSession?.user.id;
    if (!userId) throw new ApiError(401, "Authentication required");

    const conversationId = conversationIdSchema.safeParse(
      request.params.conversationId,
    );
    if (!conversationId.success)
      throw new ApiError(400, "Invalid conversation ID");

    const conversation = await getConversationById(userId, conversationId.data);
    response
      .status(200)
      .json({
        success: true,
        message: "Conversation fetched successfully",
        data: conversation,
      });
  } catch (error) {
    next(error);
  }
}

export async function listMessagesController(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  try {
    const userId = response.locals.authSession?.user.id;
    if (!userId) throw new ApiError(401, "Authentication required");

    const conversationId = conversationIdSchema.safeParse(
      request.params.conversationId,
    );
    if (!conversationId.success)
      throw new ApiError(400, "Invalid conversation ID");

    const input = listMessagesSchema.safeParse(request.query);
    if (!input.success) {
      throw new ApiError(
        400,
        input.error.issues[0]?.message ?? "Invalid pagination parameters",
      );
    }

    const result = await listConversationMessages(userId, conversationId.data, {
      limit: input.data.limit ?? 20,
      ...(input.data.cursor ? { cursor: input.data.cursor } : {}),
    });
    response.status(200).json({
      success: true,
      message: "Messages fetched successfully",
      data: result.messages,
      pagination: result.pagination,
    });
  } catch (error) {
    next(error);
  }
}

export async function submitMessageController(
  request: Request,
  response: Response,
  next: NextFunction,
) {
  try {
    const userId = response.locals.authSession?.user.id;
    if (!userId) throw new ApiError(401, "Authentication required");

    const conversationId = conversationIdSchema.safeParse(
      request.params.conversationId,
    );
    if (!conversationId.success)
      throw new ApiError(400, "Invalid conversation ID");

    const input = submitMessageSchema.safeParse(request.body);
    if (!input.success) {
      throw new ApiError(
        400,
        input.error.issues[0]?.message ?? "Invalid message details",
      );
    }

    const result = await submitConversationMessage(
      userId,
      conversationId.data,
      input.data,
    );
    response.status(result.replayed ? 200 : 202).json({
      success: true,
      message: result.replayed
        ? "Message was already submitted"
        : "Message accepted for execution",
      data: result,
    });
  } catch (error) {
    next(error);
  }
}
