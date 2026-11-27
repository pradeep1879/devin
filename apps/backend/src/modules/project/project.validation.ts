import { z } from "zod";

export const createGitHubProjectSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  repositoryId: z.string().regex(/^[1-9]\d{0,18}$/)
    .refine((value) => BigInt(value) <= 9_223_372_036_854_775_807n),
  branch: z.string().trim().min(1).max(255),
});

export const projectIdParamsSchema = z.object({ projectId: z.string().uuid() });
