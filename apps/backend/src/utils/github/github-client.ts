// import { App } from "octokit";
// import { env } from "../../config/env";


// export const githubApp = new App({
//   appId: env.githubAppId,
//   privateKey: env.githubPrivateKey.replace(/\\n/g, "\n"),
// });

// export async function getInstallationOctokit(installationId: number) {
//   return githubApp.getInstallationOctokit(installationId);
// }

// export async function generateInstallationToken(
//   installationId: number,
// ): Promise<string> {
//   const { data } = await githubApp.octokit.request(
//     "POST /app/installations/{installation_id}/access_tokens",
//     {
//       installation_id: installationId,
//     },
//   );

//   return data.token;
// }