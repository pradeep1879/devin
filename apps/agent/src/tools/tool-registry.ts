import type { ResponsesRequestToolFunction } from "@openrouter/sdk/models";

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
): ReadonlyMap<string, ResponsesRequestToolFunction> {
  const registry = new Map<string, ResponsesRequestToolFunction>();

  for (const definition of toolDefinitions) {
    // use the tool names saved for this run.
    if (allowedTools.includes(definition.name)) {
      registry.set(definition.name, definition);
    }
  }

  return registry;
}