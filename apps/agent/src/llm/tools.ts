import type { ChatFunctionTool } from "@openrouter/sdk/models";

const bashTool: ChatFunctionTool = {
  type: "function",
  function: {
    name: "bash",
    description:
      "Run a Bash command in the project sandbox to inspect files, edit code, or run tests.",
    parameters: {
      type: "object",
      properties: {
        command: {
          type: "string",
          minLength: 1
        },
      },
      required: ["command"],
      additionalProperties: false,
    },
  },
};


const subagentTool: ChatFunctionTool = {
  type: "function",
  function: {
    name: "subagent",
    description: 
      "Delegate an independent task to a subagent. Specify the scope and expected result.",
    parameters:{
      type: "object",
      properties: {
        task: {
          type: "string",
          minLength: 1,
        }
      },
      required: ["task"],
      additionalProperties: false
    }
  }
}


export const getTools = (
  allowSubagents: boolean
): ChatFunctionTool[] => {
  return allowSubagents ? [bashTool, subagentTool] : [bashTool];
}