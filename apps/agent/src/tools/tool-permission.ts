import type { createToolRegistry } from "./tool-registry.ts";

type ApprovalScope = "workspace" | "github" | "deployment";

export type ToolPermissionDecision =
  | { status: "allowed"; command: string }
  | {
      status: "approval_required";
      scope: ApprovalScope;
      requestedCommand: string;
      reason: string;
    }
  | { status: "blocked"; reason: string };

const blockedSystemCommand =
  /(?:^|[;&|\n])\s*(?:\/[\w./-]+\/)?(?:sudo|mkfs(?:\.[\w-]+)?|wipefs|fdisk|parted)(?=\s|$|[;&|])/;


  
const approvalRules: ReadonlyArray<{
  scope: ApprovalScope;
  patterns: readonly RegExp[];
  reason: string;
}> = [
  {
    scope: "github",
    patterns: [
      /(?:^|[;&|\n])\s*git[ \t]+push\b/,
      /(?:^|[;&|\n])\s*gh[ \t]+(?:pr|issue|release|repo)[ \t]+(?:create|edit|merge|close|delete|comment|review)\b/,
      /(?:^|[;&|\n])\s*gh[ \t]+api\b/,
    ],
    reason: "Use the backend's GitHub approval flow for this action.",
  },
  {
    scope: "deployment",
    patterns: [
      /(?:^|[;&|\n])\s*(?:terraform|tofu)[ \t]+(?:apply|destroy)\b/,
      /(?:^|[;&|\n])\s*kubectl[ \t]+(?:apply|delete|replace)\b/,
    ],
    reason: "Changing deployed infrastructure requires approval.",
  },
  {
    scope: "workspace",
    patterns: [
      /(?:^|[;&|\n])\s*(?:\/[\w./-]+\/)?rm\b[^;&|\n]*[ \t](?:--recursive|-[a-zA-Z]*[rR][a-zA-Z]*)(?=\s|$|[;&|])/,
      /(?:^|[;&|\n])\s*find[ \t]+[^;&|\n]*[ \t]-delete\b/,
      /(?:^|[;&|\n])\s*git[ \t]+reset\b[^;&|\n]*[ \t]--hard\b/,
      /(?:^|[;&|\n])\s*git[ \t]+clean\b[^;&|\n]*[ \t](?:--force|-[a-zA-Z]*f[a-zA-Z]*)(?=\s|$|[;&|])/,
      /(?:^|[;&|\n])\s*git[ \t]+(?:restore\b|checkout[ \t]+--(?=\s|$))/,
    ],
    reason: "Discarding workspace files or changes requires approval.",
  },
];

export function checkToolPermission(input: {
  registry: ReturnType<typeof createToolRegistry>;
  toolName: string;
  command: string;
}): ToolPermissionDecision {
  const { registry, toolName, command } = input;

  if (toolName !== "bash" || !registry.has(toolName)) {
    return { status: "blocked", reason: "Tool is unavailable for this run." };
  }

  const requestedCommand = command.trim();
  if (!requestedCommand || requestedCommand.includes("\0")) {
    return { status: "blocked", reason: "Invalid shell command." };
  }

  if (blockedSystemCommand.test(requestedCommand)) {
    return {
      status: "blocked",
      reason: "System-level commands are unavailable in this workspace.",
    };
  }

  // these rules spot common requests that need an approval.
  const rule = approvalRules.find(({ patterns }) =>
    patterns.some((pattern) => pattern.test(requestedCommand)),
  );

  if (rule) {
    return {
      status: "approval_required",
      scope: rule.scope,
      requestedCommand,
      reason: rule.reason,
    };
  }

  // routine development runs inside the isolated draft sandbox.
  return { status: "allowed", command: requestedCommand };
}