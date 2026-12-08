import { resolveExecutionStartRevision as resolveWorkspaceStart } from "@repo/db/workspace-start";
import { z } from "zod";
import { ApiError } from "../../shared/errors/application-error.ts";
import type { RunBudgets, RunConfiguration } from "./run.types.ts";

const positiveInt = z.number().int().positive().max(2147483647);
const tokenLimit = z.coerce.bigint().positive().max(9223372036854775807n);
const usdAmount = z
  .union([z.string(), z.number()])
  .transform(String)
  .pipe(z.string().regex(/^(?:0|[1-9]\d{0,9})(?:\.\d{1,8})?$/))
  .refine(
    (value) =>
      /^(?:0|[1-9]\d{0,9})(?:\.\d{1,8})?$/.test(value) && usdUnits(value) > 0n,
    "Cost must be positive",
  );

function usdUnits(value: string) {
  const [whole = "0", fraction = ""] = value.split(".");
  return BigInt(whole) * 100000000n + BigInt(fraction.padEnd(8, "0"));
}

const configurationSchema = z.object({
  MAIN_AGENT_DEFINITION_ID: z.string().uuid().optional(),
  RUN_MAX_DURATION_MS: z.coerce.number().pipe(positiveInt).default(1800000),
  RUN_MAX_TOKENS: tokenLimit.default(200000n),
  RUN_MAX_COST_USD: usdAmount.default("10"),
  RUN_MAX_AGENTS: z.coerce.number().pipe(positiveInt).default(16),
  RUN_MAX_DEPTH: z.coerce.number().int().min(0).max(4).default(4),
});

const definitionBudgetsSchema = z.object({
  maxDurationMs: positiveInt.optional(),
  maxTokens: tokenLimit.optional(),
  maxCost: usdAmount.optional(),
  maxAgentCount: positiveInt.optional(),
  maxDepth: z.number().int().min(0).max(4).optional(),
});

// Defaults are server ceilings, not target usage. Definition defaults may lower them.
export function getRunConfiguration(
  environment: Record<string, string | undefined> = process.env,
): RunConfiguration {
  const result = configurationSchema.safeParse(environment);
  if (!result.success) {
    throw new ApiError(503, "Run configuration is invalid");
  }

  return {
    mainAgentDefinitionId: result.data.MAIN_AGENT_DEFINITION_ID,
    budgets: {
      maxDurationMs: result.data.RUN_MAX_DURATION_MS,
      maxTokens: result.data.RUN_MAX_TOKENS,
      maxCost: result.data.RUN_MAX_COST_USD,
      maxAgentCount: result.data.RUN_MAX_AGENTS,
      maxDepth: result.data.RUN_MAX_DEPTH,
    },
  };
}

export function resolveRunBudgets(
  defaultBudgets: unknown,
  ceilings: RunBudgets,
): RunBudgets {
  const result = definitionBudgetsSchema.safeParse(defaultBudgets);
  if (!result.success) {
    throw new ApiError(503, "Main agent definition budgets are invalid");
  }
  const defaults = result.data;

  return {
    maxDurationMs: Math.min(
      defaults.maxDurationMs ?? ceilings.maxDurationMs,
      ceilings.maxDurationMs,
    ),
    maxTokens:
      defaults.maxTokens !== undefined &&
      defaults.maxTokens < ceilings.maxTokens
        ? defaults.maxTokens
        : ceilings.maxTokens,
    maxCost:
      defaults.maxCost !== undefined &&
      usdUnits(defaults.maxCost) < usdUnits(ceilings.maxCost)
        ? defaults.maxCost
        : ceilings.maxCost,
    maxAgentCount: Math.min(
      defaults.maxAgentCount ?? ceilings.maxAgentCount,
      ceilings.maxAgentCount,
    ),
    maxDepth: Math.min(
      defaults.maxDepth ?? ceilings.maxDepth,
      ceilings.maxDepth,
    ),
  };
}


export function resolveExecutionStartRevision(
  workspace: Parameters<typeof resolveWorkspaceStart>[0],
) {
  try {
    return resolveWorkspaceStart(workspace);
  } catch (error) {
    if (error instanceof Error) throw new ApiError(409, error.message);
    throw error;
  }
}
