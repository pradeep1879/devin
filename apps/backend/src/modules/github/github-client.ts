import { App } from "octokit";
import { env } from "../../config/env";
import { ApiError } from "../../shared/errors/application-error";
import { z } from "zod";

const githubTokenResponseSchema = z.object({
  access_token: z.string().optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});


export const githubApp = new App({
  appId: env.githubAppId,
  privateKey: env.githubPrivateKey.replace(/\\n/g, "\n")
});


export async function getInstallationOctokit(installationId: number){
  return githubApp.getInstallationOctokit(installationId);
}

export async function generateInstallationToken(installationId: number){
  const { data } = await githubApp.octokit.request(
    "POST /app/installations/{installation_id}/access_tokens",{
      installation_id: installationId
    }
  );

  return data.token;
}


export async function getGitHubUserAccessToken(
  code: string,
  codeVerifier: string
): Promise<string> {
  const response = await fetch(
    "https://github.com/login/oauth/access_token",
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        client_id: env.githubClientId,
        client_secret: env.githubClientSecret,
        redirect_uri: env.githubAppCallbackUrl,
        code,
        code_verifier: codeVerifier,
      }),
    }
  );

  const data = githubTokenResponseSchema.parse(
    await response.json()
  );

  if (!response.ok || !data.access_token || data.error) {
    throw new ApiError(403,"GitHub user authorization failed");
  }

  return data.access_token;
}



