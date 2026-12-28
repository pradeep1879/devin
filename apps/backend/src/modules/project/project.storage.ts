import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { generateInstallationToken } from "../github/github-client";

import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { env } from "../../config/env";
import { createReadStream, createWriteStream } from "node:fs";
import { stat } from "node:fs/promises"; //retrieves information about a file without reading its contents.
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

const s3 = new S3Client({
  region: env.awsRegion,
});


console.log("S3 configuration:", {
  configuredRegion: env.awsRegion,
  configuredBucket: env.awsS3Bucket,
  processRegion: process.env.AWS_REGION,
  processBucket: process.env.AWS_S3_BUCKET,
});

console.log("S3 region:", await s3.config.region());
//executes the specified executable directly, passing arguments separately.
const execFileAsync = promisify(execFile);

export async function runGit(args: string[], cwd?: string, env?: NodeJS.ProcessEnv) {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    env: {
      ...process.env,
      ...env
    }
  });

  return stdout.trim();
}

export async function getGitHubAuth(
  cloneUrl: string,
  installationId: number
) {
  if (!/^https:\/\/github\.com\/[\w-]+\/[\w.-]+\.git$/.test(cloneUrl)) {
    throw new Error("Invalid GitHub repository URL");
  }

  const token = await generateInstallationToken(
    installationId
  );

  const credentials = Buffer.from(
    `x-access-token:${token}`
  ).toString("base64");

  return {
    options: [
      "--config-env=http.https://github.com/.extraHeader=GITHUB_AUTH_HEADER",
      "-c", "http.followRedirects=false",
      "-c", "credential.helper=",
      "-c", "core.hooksPath=/dev/null",
    ],

    env: {
      GITHUB_AUTH_HEADER: `Authorization: Basic ${credentials}`,
      GIT_TERMINAL_PROMPT: "0",
    },
  };
}


export async function cloneRepository(
  cloneUrl: string,
  installationId: number,
  destination: string
){
  const auth = await getGitHubAuth(cloneUrl, installationId);

  await runGit([
      ...auth.options,
      "clone",
      "--no-chekckout",
      cloneUrl,
      destination
    ],
    undefined,
     auth.env
  )

  return await runGit(
    ["symbolic-ref", "--short", "HEAD"],
    destination
  );
}

export async function createGitBundle(
  repositoryPath: string,
  bundlePath: string
) {
  const commit = await runGit(
    ["rev-parse", "HEAD"],
    repositoryPath
  );

  await runGit(
    ["bundle", "create", bundlePath, "--all"],
    repositoryPath
  );

  return commit;
}


export async function uploadBundle(
  bundlePath: string,
  storageKey: string
) {
  const { size } = await stat(bundlePath);

  //streaming helps reduce backend memory usage, 
  //especially when multiple users import repositories concurrently.
  await s3.send(
    new PutObjectCommand({
      Bucket: env.awsS3Bucket,
      Key: storageKey,
      Body: createReadStream(bundlePath),
      ContentLength: size,
      ContentType: "application/octet-stream",
    })
  );

  return storageKey;
}


export async function downloadBundle(
  storageKey: string,
  destination: string
) {
  const response = await s3.send(
    new GetObjectCommand({
      Bucket: env.awsS3Bucket,
      Key: storageKey,
    })
  );

  if (!response.Body || !(response.Body instanceof Readable)) {
    throw new Error("Expected a readable S3 response body");
  }

  await pipeline( //connects streams together and manages the transfer of data between them.
    response.Body,
    createWriteStream(destination)
  );

  return destination;
}


export async function restoreRepository(
  bundlePath: string,
  destination: string,
  branchName: string,
  commit: string
) {
  await runGit([
    "clone",
    "--no-checkout",
    bundlePath,
    destination,
  ]);

  await runGit(
    ["switch", "-C", branchName, commit],
    destination
  );

  await runGit(
    ["remote", "remove", "origin"],
    destination
  );

  return destination;
}

// for empty project
export async function initializeRepository(
  repositoryPath: string
) {
  await runGit([
    "init",
    "-b",
    "main",
    repositoryPath,
  ]);

  await runGit(
    [
      "-c",
      "user.name=Cloud Agent",
      "-c",
      "user.email=agent@cloud-agent.local",
      "commit",
      "--allow-empty",
      "-m",
      "Initial commit",
    ],
    repositoryPath
  );
}