import z from "zod";

export const projectIdSchema = z.string().uuid("Invalid project ID");
export const conversationIdSchema = z.string().uuid("Invalid conversation ID");

export const createConversationSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200),
});

export const submitMessageSchema = z.object({
  clientMessageId: z.string().uuid("Invalid client message ID"),
  text: z.string().trim().min(1, "Message is required").max(10000),
});

export const listConversationsSchema = z.object({
  limit: z
    .string()
    .regex(/^[1-9]\d*$/, "Limit must be an integer between 1 and 100")
    .transform(Number)
    .pipe(z.number().int().min(1).max(100))
    .optional(),
  cursor: z.string().uuid("Invalid conversation cursor").optional(),
});

export const listMessagesSchema = listConversationsSchema.extend({
  cursor: z.string().uuid("Invalid message cursor").optional(),
});
