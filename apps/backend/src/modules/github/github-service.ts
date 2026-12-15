import { randomBytes } from "node:crypto";
import { redis } from "../../infra/redis/connection";
import { env } from "../../config/env";

import { getInstallationOctokit, githubApp } from "./github-client"
import { ApiError } from "../../shared/errors/application-error";
import { prisma } from "@repo/db";

const STATE_PREFIX = "github:install:";
const STATE_TTL = 600; // 10 minutes


export async function getInstallationRepositories(
  installationId: number
) {
  const octokit = await getInstallationOctokit(installationId);

  return octokit.paginate(
    "GET /installation/repositories",
    {
      per_page: 100,
    }
  );
}




export async function startGitHubInstallation(userId: string) {
  const state = randomBytes(32).toString("hex");

  await redis.set(`${STATE_PREFIX}${state}`, userId, {
    ex: STATE_TTL,
  });

  const url =
    `https://github.com/apps/${env.githubAppSlug}/installations/new` +
    `?state=${state}`;

  return { url };
}


export const completeGithubInstallation = async (
  installationId: number,
  state: string
) => {
  if(!Number.isSafeInteger(installationId) || installationId <= 0 || !/^[a-f0-9]{64}$/i.test(state)){
    throw new ApiError(400, "Invalid installation callback")
  }


  // recover the user who started the installation
  const userId = await redis.getdel<string>(
    `${STATE_PREFIX}${state}`
  );

  if(!userId){
    throw new ApiError(400, "Invalid or expired installation state")
  }

  // verify installation state directly with github
  const { data } = await githubApp.octokit.request(
    "GET /app/installations/{installation_id}", {
      installation_id: installationId
    }
  );
  if(data.id !== installationId || !data.account){
    throw new ApiError(400,"Invalid github installation")
  }

  const account = data.account;
  const isAccountLogin = "login" in account ? account.login : "slug" in account ? account.slug : null;

  if(!isAccountLogin){
    throw new ApiError(404, "Github account name is missing")
  }

  // save the installation and check the ownership of the current installation

  const installation = await prisma.$transaction(async(tx) => {
    const existing = await tx.githubInstallation.findUnique({
      where:{
        installationId: BigInt(installationId)
      }
    });
    if(existing && existing.userId !== userId){
      throw new ApiError(403, "Installation belongs to  another user")
    }

    const saved = await tx.githubInstallation.upsert({
      where:{installationId: BigInt(installationId)},
      create:{
        installationId: BigInt(installationId),
        accountId: BigInt(account.id),
        accountLogin: isAccountLogin,
        accountType: "type" in account ? account.type : "Organization",
        repositorySelection: data.repository_selection,
        userId,
        status: "ACTIVE"
      },
      update:{
        accountLogin: isAccountLogin,
        repositorySelection: data.repository_selection,
        status: "ACTIVE"
      }
    });

    if(saved.userId !== userId){
      throw new ApiError(403, "Installation belongs to another user")
    }
    return saved;
  })

  return {
    installationId: installation.installationId.toString(),
    accountLogin: installation.accountLogin
  }
}