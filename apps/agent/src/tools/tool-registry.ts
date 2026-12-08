import type { ResponsesRequestToolFunction } from "@openrouter/sdk/models";

import { rememberNoteDefinition } from "./remember-note.ts";

const bashDefinition: ResponsesRequestToolFunction = {
  type: "function",
  name: "bash",
  description: "Run a shell command in the assigned project workspace.",
  parameters: {
    type: "object",
    properties: {
      command: {
        type: "string",
        description: "The shell command to run.",
      },
    },
    required: ["command"],
    additionalProperties: false,
  },
} 

const toolDefinitions: readonly ResponsesRequestToolFunction[] = [bashDefinition];

export function createToolRegistry(
  allowedTools: readonly string[],
  delegation?: {
    canDelegate: boolean;
    childDefinitions: readonly { id: string; name: string }[];
  },
): ReadonlyMap<string, ResponsesRequestToolFunction> {
  // saving a note works without a sandbox.
  const registry = new Map([[rememberNoteDefinition.name, rememberNoteDefinition]]);

  for (const definition of toolDefinitions) {
    if (allowedTools.includes(definition.name)) {
      registry.set(definition.name, definition);
    }
  }

  if (delegation?.canDelegate === true && delegation.childDefinitions.length > 0) {
    const children = delegation.childDefinitions;

    // the worker supplies these ids from the parent's allowlist.
    registry.set("delegate_task", {
      type: "function",
      name: "delegate_task",
      description:
        "Give a focused read-only task to a child agent and wait for its result. " +
        "Include the relevant details because the child has its own context.",
      parameters: {
        type: "object",
        properties: {
          childDefinitionId: {
            type: "string",
            enum: children.map(({ id }) => id),
            description: children.map(({ id, name }) => `${name} (${id})`).join(", "),
          },
          title: { type: "string", minLength: 1, maxLength: 200 },
          instructions: { type: "string", minLength: 1 },
        },
        required: ["childDefinitionId", "title", "instructions"],
        additionalProperties: false,
      },
    });
  }

  return registry;
}
