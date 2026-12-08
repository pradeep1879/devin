import { createHash } from "node:crypto";
import {
  HeadObjectCommand,
  PutObjectCommand,
  S3ServiceException,
  type S3Client,
} from "@aws-sdk/client-s3";
import type { prisma } from "@repo/db";

export async function uploadBashOutput({
  s3,
  bucket,
  execution,
  artifactId,
  callId,
  stream,
  output,
  signal,
}: {
  s3: S3Client;
  bucket: string;
  execution: { id: string; runId: string; projectId: string };
  artifactId: string;
  callId: string;
  stream: "stdout" | "stderr";
  output: string;
  signal: AbortSignal;
}) {
  signal.throwIfAborted();

  const body = Buffer.from(output, "utf8");
  const digest = createHash("sha256").update(body).digest();
  const checksumBase64 = digest.toString("base64");
  const contentType = "text/plain; charset=utf-8";

  // keep the same key if this stream has to be retried.
  const storageKey = `projects/${execution.projectId}/executions/${execution.id}/artifacts/${artifactId}/${stream}.txt`;
  const object = { Bucket: bucket, Key: storageKey };
  const options = { abortSignal: signal };

  try {
    await s3.send(new PutObjectCommand({
      ...object,
      Body: body,
      ContentType: contentType,
      ChecksumSHA256: checksumBase64,
      IfNoneMatch: "*",
    }), options);
  } catch (error) {
    if (
      !(error instanceof S3ServiceException) ||
      error.$metadata.httpStatusCode !== 412
    ) {
      throw error;
    }

    // the first upload may have worked before its response was lost.
    const existing = await s3.send(
      new HeadObjectCommand({ ...object, ChecksumMode: "ENABLED" }),
      options,
    );

    if (
      existing.ChecksumSHA256 !== checksumBase64 ||
      existing.ContentLength !== body.length ||
      existing.ContentType !== contentType
    ) {
      throw new Error("Artifact key is already used for different content");
    }
  }

  return {
    id: artifactId,
    projectId: execution.projectId,
    runId: execution.runId,
    executionId: execution.id,
    kind: "LOG",
    storageKey,
    contentType,
    size: BigInt(body.length),
    checksum: digest.toString("hex"),
    metadata: { callId, stream },
  } satisfies Parameters<typeof prisma.artifact.create>[0]["data"];
}