import { generateInstallationToken } from "../../infra/github/github-client.ts";
import { executeAgentRun } from "../agent-run/agent-run.execution";
import { createSandbox, terminateSandbox } from "./sandbox.service";


// async function main() {
//   const sandbox = await createSandbox();

//   try {
//     console.log("Sandbox created:", sandbox.sandboxId);

//     const result = await sandbox.commands.run('echo "Hello from E2B!"');
//     console.log("Output:", result.stdout);
//   } finally {
//     await terminateSandbox(sandbox.sandboxId);
//     console.log("Sandbox terminated");
//   }
// }

// main().catch(console.error);



async function main() {
  await executeAgentRun("6e559c71-e065-461f-9b00-7ab8d4bba748");
}

main().catch(console.error);



// async function main() {
//   const installationId = 186143240; // Replace with your actual installation ID

//   const token = await generateInstallationToken(installationId);

//   console.log("Token generated:", Boolean(token));
//   console.log("Token length:", token.length);
// }

// main().catch(console.error);
