import z from "zod";

export const importProjectSchema = z.object({
  repositoryId: z.string().uuid(),
});

export const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

export const projectIdSchema = z.string().uuid();