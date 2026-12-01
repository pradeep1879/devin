import { z } from "zod";

export const runIdSchema = z.string().uuid("Invalid run ID");
