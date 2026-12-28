import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os"
import { ApiError } from "../../shared/errors/application-error"
import { getInstallationOctokit } from "../github/github-client"
import { downloadBundle, getGitHubAuth, restoreRepository, runGit } from "../project/project.storage"
import { prisma } from  "@repo/db"
import { join } from "node:path";
import { rm } from "node:fs/promises";
import { RequestError } from "octokit";

type PushConversationInput = {
  storageKey: string;
  branchName: string;
  currentCommit: string;
  cloneUrl: string;
  installationId: number;
}

export const getPublishContext = async (
  userId: string,
  conversationId: string
) => {
  if(!userId){
    throw new ApiError(401, "Authentication required")
  }

  if(!conversationId){
    throw new ApiError(400, "ConversationId is not valid")
  }

  const conversation = await prisma.conversation.findUnique({
    where:{
      id: conversationId,
      project:{
        userId
      }
    },
    include:{
      project:{
        include:{
          githubRepository:{
            include:{
              installation: true,
            }
          }
        }
      }
    }
  });

  if(!conversation){
    throw new ApiError(404, "Conversation not found.")
  }

  const { project, branchName, currentCommit, baseCommit, storageKey } = conversation

  const repository = project.githubRepository;

  if (project.source !== "GITHUB" || !repository) {
    throw new ApiError(409, "This project has no connected GitHub repository");
  }

  const { installation } = repository;
  if(installation.status !== "ACTIVE" || !repository.isAccessible || installation.userId !== userId ){
    throw new ApiError(403, "Github repository access is unavailable.")
  }

  if(conversation.activeRunId !== null){
    throw new ApiError(409, "Wait for agent to finish before publishing.")
  }

  if(!baseCommit || !currentCommit || !storageKey){
    throw new ApiError(409, "Conversation checkpoint is missing.")
  }

  const baseBranch = project.githubBranch;

  if(!baseBranch || branchName !== `conversation/${conversation.id}` || branchName === baseBranch){
    throw new ApiError(409, "Invalid pull request branches.")
  }

  if (conversation.prNumber === null && currentCommit === baseCommit) {
    throw new ApiError(409, "No saved changes to publish");
  }

  const installationId = Number(installation.installationId);
  if (!Number.isSafeInteger(installationId) || installationId <= 0) {
    throw new ApiError(500, "Invalid GitHub installation ID");
  }

  return {
    conversationId: conversation.id,
    title: conversation.title,
    owner: repository.owner,
    repo: repository.name,
    cloneUrl: repository.cloneUrl,
    installationId,
    baseBranch,
    branchName,
    baseCommit,
    currentCommit,
    storageKey,
    prNumber: conversation.prNumber,
    prUrl: conversation.prUrl,
  };
}

export const findExisintPullRequest = async (
  context: Awaited<ReturnType<typeof getPublishContext>>
) => {
  const { owner, repo, installationId, baseBranch, prNumber, branchName } = context

  const ocktokit = await getInstallationOctokit(installationId);
  let pr;

  if(prNumber !== null){
    const { data } = await ocktokit.request(
      "GET /repos/{owner}/{repo}/pulls/{pull_number}",
      {
        owner,
        repo,
        pull_number: prNumber
      },
    );
    pr = data;
  }else {
    const { data } = await ocktokit.request(
      "GET /repos/{owner}/{repo}/pulls",
      {
        owner,
        repo,
        head: `${owner}:${branchName}`,
        base: baseBranch,
        state: "all",
        sort: "created",
        direction: "desc",
        per_page: 1,
      }
    );

    pr = data[0];
    if(!pr) return null;
  }

  if(pr.head.ref !== branchName || pr.base.ref !== baseBranch || pr.head.repo.id !== pr.base.repo.id){
    throw new ApiError(409, "Pull request no longer matches this conversation");
  }

  let status: "OPEN" | "CLOSED" | "MERGED";
  if(pr.merged_at){
    status = "MERGED";
  }else if(pr.state === "OPEN") {
    status = "OPEN"
  }else {
    status = "CLOSED"
  }

  return {
    prNumber: pr.number,
    prUrl: pr.html_url,
    headCommit: pr.head.sha,
    status
  }
}

export const pushConversationBranch = async ({
  storageKey,
  branchName,
  cloneUrl,
  currentCommit,
  installationId
}: PushConversationInput): Promise<void> => {
  if (!/^conversation\/[\w-]+$/.test(branchName)) {
    throw new Error("Invalid conversation branch");
  }

  if (!/^[a-f0-9]{40}$/.test(currentCommit)) {
    throw new Error("Invalid checkpoint commit");
  }

  const directory = await mkdtemp(
    join(tmpdir(), "cloud-agent-push-")
  );

  try {
    const bundle = await downloadBundle(storageKey, join(directory, "workspace.bundle"));

    const repository = await restoreRepository(
      bundle,
      join(directory, "repository"),
      branchName,
      currentCommit
    );

    const auth = await getGitHubAuth(
      cloneUrl,
      installationId
    );
    
    await runGit(
      [
        ...auth.options,
        "push",
        "--no-follow-tags",
        "--recurse-submodules=no",
        cloneUrl,
        `HEAD:refs/heads/${branchName}`,
      ],
      repository,
      auth.env
    )
  } finally {
    await rm(directory,{
      recursive: true,
      force: true,
    })
  }
}

export const publishConversation = async (
  userId: string,
  conversationId: string
) => {
  const context = await getPublishContext(userId, conversationId);

  let pr = await findExisintPullRequest(context);

  let action: "CREATED" | "UPDATED" | "NONE" = "NONE";

  if(!pr){
    await pushConversationBranch(context);

    const ocktokit = await getInstallationOctokit(context.installationId);

    try {
      const { data } = await ocktokit.request(
        "POST /repos/{owner}/{repo}/pulls",
        {
          owner: context.owner,
          repo: context.repo,
          title: context.title,
          head: context.branchName,
          base: context.baseBranch
        }
      );
      
      pr = {
        prNumber: data.number,
        prUrl: data.html_url,
        headCommit: data.head.sha,
        status: "OPEN",
      };

      action = "CREATED"
    } catch (error) {
      if(!(error instanceof RequestError) || error.status !== 422){
        throw error;
      }

      pr = await findExisintPullRequest(context); // another click may have opened the same pr
      if(pr?.status !== "OPEN" || pr.headCommit !== context.currentCommit){
        throw error
      }
    }
  }else if(pr.status === "OPEN" || pr.headCommit !== context.baseCommit){
    // pushing to the same branch , updates the open pr
    await pushConversationBranch(context);
    action = "UPDATED"
  }
  
  if (pr === null) {
    throw new ApiError(502, "Could not confirm the pull request on GitHub");
  }

  const { prNumber, prUrl, status } = pr;
  if(context.prNumber !== prNumber || context.prUrl !== prUrl){
    await prisma.conversation.update({
      where:{
        id: conversationId,
        project: { userId }
      },
      data:{
        prNumber,
        prUrl
      }
    });
  }

  return {
    prNumber,
    prUrl,
    status,
    action
  }
}