import { mkdtemp } from "node:fs/promises";
import { ApiError } from "../../shared/errors/application-error"
import { downloadBundle, runGit } from '../project/project.storage'
import { ConversationNotFoundError, getConversationById } from '../conversations/conversation.service'
import { join } from "node:path";
import { tmpdir } from "node:os";
import { rm } from "node:fs/promises";
import { promisify } from "node:util";
import { execFile } from "node:child_process";


type GetBundleDiffInput = {
  storageKey: string;
  baseCommit: string;
  currentCommit: string;
}

type FileStatus = "ADDED" | "MODIFIED" | "DELETED";

export const getBundleDiff = async ({
  storageKey,
  baseCommit,
  currentCommit
}: GetBundleDiffInput) => {
  const commitPattern = /^[a-f0-9]{40}$/;
  if(!commitPattern.test(baseCommit) || !commitPattern.test(currentCommit)){
    throw new ApiError(400, "Invalid diff commit");
  }

  if(baseCommit === currentCommit){
    return {
      nameStatus: "",
      numStat: "",
      diff: ""
    }
  }

  const directory = await mkdtemp(
    join(tmpdir(), "cloud-agent-diff")
  )

  try {
    const bundle = await downloadBundle(storageKey, join(directory, "workspace.bundle"))
    const repository = join(directory, "repository.git")

    await runGit(["clone", "--bare", bundle, repository]);

    const execFileAsync = promisify(execFile);
    async function readDiff(...options: string[]) {
      const { stdout } = await execFileAsync("git", [
        "diff", "--no-color", "--no-renames", "--no-ext-diff", "--no-textconv",
        ...options, baseCommit, currentCommit, "--",
      ],{
        cwd: repository,
        maxBuffer: 10 * 1024 * 1024
      });
      return stdout
    }

    const nameStatus = await readDiff("--name-status", "-z");
    const numStat = await readDiff("--numstat", "-z");
    const diff = await readDiff("--patch");

    return { nameStatus, numStat, diff };

  } finally{
    await rm(directory, { recursive: true, force: true })
  }
}


export const parseDiffStats = (
  nameStatus: string,
  numStat: string
) => {
  const parts = nameStatus.split("\0");
  const statusByPath = new Map<string, FileStatus>(); // string = filepath, 

  for(let i = 0; i < parts.length - 1; i +=2){
    const code = parts[i];
    const path = parts[i + 1];

    if(!path){
      throw new ApiError(404, "Missing file path in Git diff")
    }

    if (code === "A") {
      statusByPath.set(path, "ADDED");
    } else if (code === "D") {
      statusByPath.set(path, "DELETED");
    } else if (code === "M" || code === "T") {
      statusByPath.set(path, "MODIFIED");
    } else {
      throw new ApiError(409, "Unexpected Git file status");
    }
  }


  const files = [];
  let additions = 0;
  let deletions = 0;

  for (const row of numStat.split("\0")) {
    if (!row) continue;

    // a filename can contain tabs too
    const [added, removed, ...pathParts] = row.split("\t");
    const path = pathParts.join("\t");
    const status = statusByPath.get(path);
    if (!status) throw new Error("Missing file status in Git diff");

    // git reports "-" for binary files
    const fileAdditions = added === "-" ? null : Number(added);
    const fileDeletions = removed === "-" ? null : Number(removed);

    additions += fileAdditions ?? 0;
    deletions += fileDeletions ?? 0;
    files.push({ path, status, additions: fileAdditions, deletions: fileDeletions });
  }

  return { filesChanged: files.length, additions, deletions, files };

}



export const getConversationDiff = async(userId: string, conversationId: string) =>{
  if (!userId) throw new ApiError(401, "Authentication required");
  if (!conversationId) throw new ApiError(400, "Conversation ID is required");

  try {
    const conversation = await getConversationById(userId, conversationId);
    const { baseCommit, currentCommit, storageKey } = conversation;

    if (!baseCommit || !currentCommit || !storageKey) {
      throw new ApiError(409, "Conversation checkpoint is missing");
    }

    // use the last saved checkpoint even if the agent is still working
    const { nameStatus, numStat, diff } = await getBundleDiff({
      storageKey,
      baseCommit,
      currentCommit,
    });

    const stats = parseDiffStats(nameStatus, numStat);
    return { baseCommit, currentCommit, ...stats, diff };
  } catch (error) {
    if (error instanceof ConversationNotFoundError) {
      throw new ApiError(404, "Conversation not found");
    }

    if(error instanceof Error && "code" in error && error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
      throw new ApiError(422, "Diff is too large to display");
    }
    throw error;
  }
}


