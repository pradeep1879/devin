import { createHash, randomBytes } from "node:crypto";
import { redis } from "../../infra/redis/connection";
import { env } from "../../config/env";

import { getGitHubUserAccessToken, getInstallationOctokit, githubApp } from "./github-client"
import { ApiError } from "../../shared/errors/application-error";
import { prisma } from "@repo/db";
import { Octokit } from "octokit";

const STATE_PREFIX = "github:install:";
const STATE_TTL = 600; // 10 minutes


type GitHubAuthorizationState = {
  userId: string;
  installationId: number;
  codeVerifier: string;
};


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

const saveVerifiedInstallation = async (
  installationId: number,
  userId: string,
  githubUserId: bigint
) => {
   if (
    !Number.isSafeInteger(installationId) ||
    installationId <= 0 ||
    !Number.isSafeInteger(githubUserId) ||
    githubUserId <= 0
  ) {
    throw new Error("Invalid installation ID or GitHub user ID");
  }


  // verify installation state directly with github
  const { data } = await githubApp.octokit.request(
    "GET /app/installations/{installation_id}", {
      installation_id: installationId
    }
  );
  if (
    data.id !== installationId ||
    data.target_type !== "User" ||
    !data.account ||
    toGitHubUserId(data.account.id) !== githubUserId ||
    data.suspended_at
  ) {
    throw new Error("Invalid GitHub installation");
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
  await syncInstallationRepositories(installationId);
  return {
    installationId: installation.installationId.toString(),
    accountLogin: installation.accountLogin
  }
}

export const syncInstallationRepositories = async (
  installationId: number
) => {
  const installation = await prisma.githubInstallation.findUnique({
    where:{ installationId }
  });

  if(!installation || installation.status !== "ACTIVE"){
    throw new ApiError(400, "This github installation is not active or invalid")
  }

  const repositories = await getInstallationRepositories(installationId);

  const repositoryIds = repositories.map((repo) => BigInt(repo.id));

  await prisma.$transaction(async(tx) => {
    for(const repo of repositories){
      const fields = {
        repositoryId: BigInt(repo.id),
        name: repo.name,
        owner: repo.owner.login,
        fullName: repo.full_name,
        description: repo.description ?? null,
        language: repo.language ?? null,
        defaultBranch: repo.default_branch ?? null,
        cloneUrl: repo.clone_url,
        htmlUrl: repo.html_url,
        isPrivate: repo.private,
        visibility:
          repo.visibility ?? (repo.private ? "private" : "public"),
        isAccessible: true,
      };

      await tx.githubRepository.upsert({
        where: {
          repositoryId_githubInstallationId: {
            repositoryId: BigInt(repo.id),
            githubInstallationId: installation.id,
          },
        },
        create: {
          ...fields,
          githubInstallationId: installation.id,
        },
        update: fields,
      })
    }
    //every repository belonging to that installation is marked inaccessible.
    await tx.githubRepository.updateMany({
      where:{
        githubInstallationId: installation.id,
        ...(repositoryIds.length > 0 ? { repositoryId: { notIn: repositoryIds}} : {})
      },
      data:{
        isAccessible: false
      }
    });
  });


  return {
    repositoryCount: repositories.length
  }
}

export async function getUserInstallations(userId: string) {
  const installations = await prisma.githubInstallation.findMany({
    where: {
      userId,
    },
    include: {
      _count: {
        select: {
          repositories: {
            where: {
              isAccessible: true,
            },
          },
        },
      },
    },
    orderBy: {
      updatedAt: "desc",
    },
  });

  return installations.map(
    ({ installationId, accountId, _count, ...fields }) => ({
      ...fields,
      installationId: installationId.toString(),
      accountId: accountId.toString(),
      repositoryCount: _count.repositories,
    })
  );
}


export async function getUserRepositories(
  userId: string,
  filters: {
    search?: string;
    visibility?: "public" | "private";
  } = {}
) {
  const repositories = await prisma.githubRepository.findMany({
    where: {
      isAccessible: true,

      installation: {
        userId,
        status: "ACTIVE",
      },

      visibility: filters.visibility,

      fullName: filters.search
        ? {
            contains: filters.search,
            mode: "insensitive",
          }
        : undefined,
    },

    include: {
      installation: {
        select: {
          installationId: true,
          accountLogin: true,
          accountType: true,
          status: true,
          htmlUrl: true,
        },
      },
    },

    orderBy: {
      name: "asc",
    },
  });

  return repositories.map(
    ({ repositoryId, installation, ...fields }) => ({
      ...fields,
      repositoryId: repositoryId.toString(),
      installation: {
        ...installation,
        installationId: installation.installationId.toString(),
      },
    })
  );
}


export async function refreshUserGitHubInstallation(
  userId: string,
  installationId: number
) {
  if(!Number.isSafeInteger(installationId) || installationId <= 0){
    throw new ApiError(400, "Invalid installation ID");
  }

  const installation = await prisma.githubInstallation.findUnique({
    where: {
      installationId: BigInt(installationId),
    },
  });

  if(!installation || installation.userId !== userId){
    throw new ApiError(404, "Installation not found");
  }

  if(installation.status !== "ACTIVE"){
    throw new ApiError(409, "Installation is not active");
  }

  const { data } = await githubApp.octokit.request(
    "GET /app/installations/{installation_id}",
    {
      installation_id: installationId,
    }
  );

  if(!data.account || BigInt(data.account.id) !== installation.accountId){
    throw new ApiError(409, "Installation verification failed");
  }

  const result = await syncInstallationRepositories(
    installationId
  );

  await prisma.githubInstallation.update({
    where: {
      id: installation.id,
    },
    data: {
      repositorySelection: data.repository_selection,
    },
  });

  return {
    installationId: installationId.toString(),
    repositoryCount: result.repositoryCount,
  };
}


export async function startGitHubAuthorization(
  userId: string,
  installationId: number,
  installationState: string
) {
  const stateUserId = await redis.getdel<string>(
    `${STATE_PREFIX}${installationState}`
  );

  if (!stateUserId || stateUserId !== userId) {
    throw new Error("Invalid installation state");
  }

  const state = randomBytes(32).toString("hex");

  const codeVerifier = randomBytes(32).toString("base64url");

  const codeChallenge = createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");

  await redis.set(
    `github:authorize:${state}`,
    {
      userId,
      installationId,
      codeVerifier,
    },
    { ex: 600 }
  );

  const url = new URL(
    "https://github.com/login/oauth/authorize"
  );

  url.searchParams.set("client_id", env.githubClientId);
  url.searchParams.set("redirect_uri", env.githubAppCallbackUrl);
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");

  return { url: url.toString() };
}


function toGitHubUserId(id: number | bigint): bigint {
  if(typeof id === "number" && !Number.isSafeInteger(id)){
    throw new ApiError(400, "Invalid GitHub user ID");
  }

  return BigInt(id);
}

export async function completeGitHubAuthorization(
  userId: string,
  code: string,
  state: string
) {
  const authorization =
    await redis.getdel<GitHubAuthorizationState>(
      `github:authorize:${state}`
    );

  if(!authorization || authorization.userId !== userId) {
    throw new Error("Invalid authorization state");
  }

  const token = await getGitHubUserAccessToken(
    code,
    authorization.codeVerifier
  );

  const octokit = new Octokit({ auth: token });

  const { data: githubUser } = await octokit.request(
    "GET /user"
  );

  const githubUserId = toGitHubUserId(githubUser.id);

  const installations = await octokit.paginate(
    "GET /user/installations",
    { per_page: 100 }
  );

  const installation = installations.find(
    (item) => item.id === authorization.installationId
  );

  if (
    !installation ||
    installation.target_type !== "User" ||
    !installation.account ||
    toGitHubUserId(installation.account.id) !== githubUserId ||
    installation.suspended_at
  ) {
    throw new Error("Unauthorized GitHub installation");
  }

  return saveVerifiedInstallation(
    authorization.installationId,
    userId,
    githubUserId
  );
}