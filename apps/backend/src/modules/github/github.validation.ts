import { z } from "zod";

export const githubIdSchema = z.string()
  .regex(/^[1-9]\d{0,18}$/)
  .refine((value) => BigInt(value) <= 9_223_372_036_854_775_807n);

export const setupQuerySchema = z.object({
  installation_id: githubIdSchema,
  setup_action: z.enum(["install", "update"]),
  state: z.string().min(1).max(512),
});

export const setupCallbackSchema = z.object({
  installationId: githubIdSchema,
  setupAction: z.enum(["install", "update"]),
  state: z.string().min(1).max(512),
});

export const installationIdQuerySchema = z.object({ installationId: githubIdSchema });
export const installationIdParamsSchema = z.object({ installationId: githubIdSchema });
export const repositoryIdParamsSchema = z.object({ repositoryId: githubIdSchema });

export type SetupQuery = z.infer<typeof setupQuerySchema>;
export type SetupCallbackInput = z.infer<typeof setupCallbackSchema>;
export type InstallationIdQuery = z.infer<typeof installationIdQuerySchema>;
export type InstallationIdParams = z.infer<typeof installationIdParamsSchema>;
export type RepositoryIdParams = z.infer<typeof repositoryIdParamsSchema>;
