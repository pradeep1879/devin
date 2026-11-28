import { z } from "zod";

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, "Project name is required").max(100),
  description: z.string().trim().max(500).optional(),
  source: z.literal("GITHUB"),
  githubRepositoryId: z.string().uuid(
    "Invalid GitHub repository ID",
  ),
  githubBranch: z.string().trim().min(1).optional(),
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  githubBranch: z.string().trim().min(1).optional(),
}).refine(
  (data) => Object.keys(data).length > 0,
  { message: "At least one field is required" },
);

export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;