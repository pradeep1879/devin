import z from "zod";

export const conversationParams = z.object({
  conversationId: z.string().uuid(),
});


export const messageBody = z.object({
  content: z.string().refine((text) => text.trim().length > 0),
});

export const runParams = conversationParams.extend({
  runId: z.string().uuid(),
});