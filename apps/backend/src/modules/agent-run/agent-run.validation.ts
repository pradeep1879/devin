import { z } from "zod";
import {
  conversationIdSchema,
  submitMessageSchema,
} from "../conversations/conversation.validation.ts";

export const createAgentRunSchema = z.object({
  conversationId: conversationIdSchema,
  clientMessageId: submitMessageSchema.shape.clientMessageId,
  task: z
    .string()
    .trim()
    .min(1, "Task is required")
    .max(10000, "Task is too long"),
});

export type CreateAgentRunInput = z.infer<
  typeof createAgentRunSchema
>
