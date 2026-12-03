import type { Sandbox } from "e2b"
import { MODEL, openRouter } from "./lib/openrouter";
import { convertOutputItemToInput, parseBashArguments } from "./tools/helper";
import type { InputsUnion1, InputUnion } from "@openrouter/sdk/models";



// 1. Agent instructions
const instructions = `
You are an AI coding agent working inside a GitHub repository.

Your workspace is: /home/user/workspace

You can execute shell commands using the bash tool.

## Task execution rules

- Understand the user's task and identify which files need to be changed.
- Inspect existing files before modifying them.
- Make the requested changes directly inside the repository.
- Preserve existing functionality unless the user explicitly asks otherwise.
- Do not modify unrelated files.
- After making changes, verify them using appropriate commands.
- Never stop after explaining what should be changed; actually implement the requested task.
- Report which files were added, modified, or deleted.

Rules:
- First inspect the repository before making changes.
- Understand the existing project structure and coding conventions.
- Make changes only when relevant to the user's task.
- Do not overwrite existing code without understanding it.
- Verify your changes by running appropriate commands or tests.
- Never claim a task is complete unless verified.
- Keep responses concise and explain what you changed.
`;

// 2. Bash tool definition
const bashTool = {
  type: "function" as const,
  name: "bash",
  description:
    "Execute a shell command inside the repository workspace. Use this to inspect files, modify code, and run tests.",
  parameters: {
    type: "object",
    properties: {
      command: {
        type: "string",
        description: "The shell command to execute",
      },
    },
    required: ["command"],
    additionalProperties: false,
  },
};

// 3. Bash tool execution
async function executeBash(sandbox: Sandbox, command: string) {
  const result = await sandbox.commands.run(command, {
    cwd: "/home/user/workspace",
    timeoutMs: 120_000,
  });

  return {
    stdout: result.stdout,
    stderr: result.stderr,
    exitCode: result.exitCode,
  };
}

// 4. Tool dispatcher
async function executeTool(
  sandbox: Sandbox,
  toolName: string,
  args: string,
) {
  switch (toolName) {
    case "bash": {
      console.log("Arguments to  run", args)
      return await executeBash(sandbox, args);
    }

    default:
      throw new Error(`Unknown tool: ${toolName}`);
  }
}

// agent loop
export async function agentLoop(sandbox: Sandbox, task: string) {
  let input: InputsUnion1[] = [
    {
      role: "user",
      content: task,
    },
  ];
  
  while (true) {

    console.log(
      "INPUT ITEMS:",
      input.map((item, index) => ({
        index,
        type: item.type,
        keys: Object.keys(item),
      })),
    );
        
    const response = await openRouter.responses.send({
      responsesRequest: {
        model: MODEL,
        instructions,
        tools: [bashTool],
        input,
      },
    });

    // Preserve the model's output in conversation history.
    input.push(...response.output.map(convertOutputItemToInput));

    // Find function calls.
    const toolCalls = response.output.filter(
      (item) => item.type === "function_call",
    );

    // No tool calls means the model has finished.
    if (toolCalls.length === 0) {
      const finalMessage = response.output
        .filter((item) => item.type === "message")
        .flatMap((item: any) => item.content ?? [])
        .filter((content: any) => content.type === "output_text")
        .map((content: any) => content.text)
        .join("\n");

      return finalMessage;
    }

    // Execute each tool call.
    for (const toolCall of toolCalls) {
      if (toolCall.type !== "function_call") continue;

      const arg =  parseBashArguments(toolCall.arguments)

      const result = await executeTool(
        sandbox,
        toolCall.name,
        arg,
      );

      // Send tool result back to the model.
      input.push({
        type: "function_call_output" as const,
        callId: toolCall.callId,
        output: JSON.stringify(result),
      });
    }
  }
}
