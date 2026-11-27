import type { z } from "zod";
import type { createGitHubProjectSchema, projectIdParamsSchema } from "./project.validation.ts";

export type CreateGitHubProjectInput = z.infer<typeof createGitHubProjectSchema>;
export type ProjectIdParams = z.infer<typeof projectIdParamsSchema>;
