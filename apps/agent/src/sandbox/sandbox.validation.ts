import z from "zod";

export const workspaceSchema = z.object({
  sandboxId: z.string().min(1),
  workingDirectory: z.string().min(1),
});

export const checkpointSchema = z.object({
  result: z.object({
    saved: z.boolean(),
    currentCommit: z.string().min(1),
    storageKey: z.string().min(1),
  }),
});

export const successSchema = z.object({
  success: z.literal(true),
});