import z from "zod";

export const idSchema = z.string().uuid();

export const createConversationSchema = z.object({
  title: z.string().trim().min(1).max(100)
    .default("New conversation"),
});

export const updateConversationSchema = z.object({
  title: z.string().trim().min(1).max(100),
});
