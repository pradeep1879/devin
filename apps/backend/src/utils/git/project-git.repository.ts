// import { execFile } from "node:child_process";
// import { lstat, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
// import { isAbsolute, join } from "node:path";
// import { promisify } from "node:util";
// import z from "zod";

// import { generateInstallationToken } from "../github/github-client.ts";
// import { ApiError } from "../../shared/errors/application-error.ts";

// export const runGit = promisify(execFile);
// const PROJECT_BASE_REF = "refs/heads/project-base";

// export async function importProjectRepository(input: {
//   projectId: string;
//   cloneUrl: string;
//   branch: string;
//   installationId: bigint;
// }): Promise<{ repositoryPath: string; commitSha: string }> {
//   if (!z.string().uuid().safeParse(input.projectId).success) {
//     throw new ApiError(400, "Invalid project ID");
//   }

//   const storageDir = process.env.PROJECT_GIT_STORAGE_DIR?.trim();

//   if (!storageDir || !isAbsolute(storageDir)) {
//     throw new ApiError(503, "PROJECT_GIT_STORAGE_DIR must be an absolute path");
//   }

//   const repositoryPath = join(storageDir, `${input.projectId}.git`);
//   const gitEnv = {
//     PATH: process.env.PATH,
//     GIT_CONFIG_NOSYSTEM: "1",
//     GIT_CONFIG_GLOBAL: "/dev/null",
//     GIT_TERMINAL_PROMPT: "0",
//   };
//   const gitOptions = {
//     encoding: "utf8" as const,
//     timeout: 120_000,
//     env: gitEnv,
//   };

//   await mkdir(storageDir, { recursive: true, mode: 0o700 });

//   const existingRepo = await lstat(repositoryPath).catch(
//     (error: NodeJS.ErrnoException) => {
//       if (error.code === "ENOENT") return undefined;
//       throw error;
//     },
//   );

//   // a retry uses the commit we already imported.
//   if (!existingRepo) {
//     let source: URL;

//     try {
//       source = new URL(input.cloneUrl);
//     } catch {
//       throw new ApiError(400, "Invalid GitHub clone URL");
//     }

//     if(
//       source.protocol !== "https:" ||
//       source.host !== "github.com" ||
//       source.username ||
//       source.password ||
//       source.search ||
//       source.hash
//     ){
//       throw new ApiError(400, "Expected a GitHub HTTPS clone URL");
//     }

//     const installationId = Number(input.installationId);
//     if(!Number.isSafeInteger(installationId) || installationId <= 0) {
//       throw new ApiError(400, "Invalid GitHub installation ID");
//     }

//     const sourceRef = `refs/heads/${input.branch}`;

//     try {
//       await runGit("git", ["check-ref-format", sourceRef], gitOptions);
//     }catch (error) {
//       if (error instanceof Error && "code" in error && error.code === 1) {
//         throw new ApiError(400, "Invalid GitHub branch name");
//       }
//       throw error;
//     }

//     // fetch into a temp repo so nobody can open it halfway through.
//     const tempRepo = await mkdtemp(join(storageDir, ".import-"));

//     try {
//       await runGit(
//         "git",
//         ["init", "--quiet", "--bare", "--template=", "--initial-branch=project-base", tempRepo],
//         gitOptions,
//       );

//       const token = await generateInstallationToken(installationId);
//       const credentials = Buffer.from(`x-access-token:${token}`).toString("base64");

//       try {
//         await runGit(
//           "git",
//           [
//             `--git-dir=${tempRepo}`,
//             "fetch",
//             "--quiet",
//             "--no-tags",
//             "--no-recurse-submodules",
//             "--",
//             source.toString(),
//             `${sourceRef}:${PROJECT_BASE_REF}`,
//           ],
//           {
//             ...gitOptions,
//             // give git the token just for this fetch.
//             env: {
//               ...gitEnv,
//               GIT_CONFIG_COUNT: "2",
//               GIT_CONFIG_KEY_0: "http.https://github.com/.extraHeader",
//               GIT_CONFIG_VALUE_0: `Authorization: Basic ${credentials}`,
//               GIT_CONFIG_KEY_1: "http.followRedirects",
//               GIT_CONFIG_VALUE_1: "false",
//             },
//           },
//         );
//       } catch {
//         throw new ApiError(502, "Could not fetch the selected GitHub branch");
//       }

//       try {
//         await rename(tempRepo, repositoryPath);
//       } catch (error) {
//         const { code } = error as NodeJS.ErrnoException;
//         // another import may have finished while this one was fetching.
//         if (code !== "EEXIST" && code !== "ENOTEMPTY") throw error;
//       }
//     } finally {
//       await rm(tempRepo, { recursive: true, force: true });
//     }
//   }

//   const { stdout } = await runGit(
//     "git",
//     [`--git-dir=${repositoryPath}`, "rev-parse", "--verify", `${PROJECT_BASE_REF}^{commit}`],
//     gitOptions,
//   );

//   return { repositoryPath, commitSha: stdout.trim() };
// }

// export async function initializeConversationBranch(input: {
//   projectId: string;
//   conversationId: string;
//   baseCommitSha: string;
// }): Promise<{ branchRef: string; baseCommitSha: string }> {
//   const { projectId, conversationId, baseCommitSha } = input;
//   const uuid = z.string().uuid();

//   if (
//     !uuid.safeParse(projectId).success ||
//     !uuid.safeParse(conversationId).success
//   ) {
//     throw new ApiError(400, "Invalid project or conversation ID");
//   }

//   // use the exact commit the backend pinned for this chat.
//   if (
//     !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(baseCommitSha) ||
//     /^0+$/.test(baseCommitSha)
//   ) {
//     throw new ApiError(400, "Invalid starting commit");
//   }

//   const storageDir = process.env.PROJECT_GIT_STORAGE_DIR?.trim();

//   if (!storageDir || !isAbsolute(storageDir)) {
//     throw new ApiError(503, "PROJECT_GIT_STORAGE_DIR must be an absolute path");
//   }

//   const repositoryPath = join(storageDir, `${projectId}.git`);
//   const gitDir = `--git-dir=${repositoryPath}`;
//   const branchRef = `refs/heads/conversations/${conversationId}`;

//   const gitOptions = {
//     encoding: "utf8" as const,
//     timeout: 10_000,
//     env: {
//       PATH: process.env.PATH,
//       GIT_CONFIG_NOSYSTEM: "1",
//       GIT_CONFIG_GLOBAL: "/dev/null",
//       GIT_TERMINAL_PROMPT: "0",
//     },
//   };

//   try {
//     // the empty last argument means create the branch only if it is missing.
//     await runGit(
//       "git",
//       [gitDir, "update-ref", "--no-deref", branchRef, baseCommitSha, ""],
//       gitOptions,
//     );
//   } catch (createError) {
//     try {
//       // a retry can find a branch that already has saved edits.
//       await runGit(
//         "git",
//         [gitDir, "merge-base", "--is-ancestor", baseCommitSha, branchRef],
//         gitOptions,
//       );
//     } catch (checkError) {
//       if (
//         checkError instanceof Error &&
//         "code" in checkError &&
//         checkError.code === 1
//       ) {
//         throw new ApiError(
//           409,
//           "Conversation branch does not contain its starting commit",
//         );
//       }

//       throw createError;
//     }
//   }

//   return { branchRef, baseCommitSha };
// }