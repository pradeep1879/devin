import { z } from "zod";

export const createAgentRunSchema = z.object({
  task: z
    .string()
    .trim()
    .min(1, "Task is required")
    .max(10000, "Task is too long"),
});

export type CreateAgentRunInput = z.infer<
  typeof createAgentRunSchema
>