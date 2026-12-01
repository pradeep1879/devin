/*
  Warnings:

  - You are about to drop the column `error` on the `AgentRun` table. All the data in the column will be lost.
  - You are about to drop the column `sandboxId` on the `AgentRun` table. All the data in the column will be lost.
  - A unique constraint covering the columns `[triggerMessageId]` on the table `AgentRun` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[finalMessageId]` on the table `AgentRun` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[conversationId]` on the table `AgentRun` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[id,conversationId]` on the table `AgentRun` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `conversationId` to the `AgentRun` table without a default value. This is not possible if the table is not empty.
  - Added the required column `maxAgentCount` to the `AgentRun` table without a default value. This is not possible if the table is not empty.
  - Added the required column `maxCost` to the `AgentRun` table without a default value. This is not possible if the table is not empty.
  - Added the required column `maxDurationMs` to the `AgentRun` table without a default value. This is not possible if the table is not empty.
  - Added the required column `maxTokens` to the `AgentRun` table without a default value. This is not possible if the table is not empty.
  - Added the required column `triggerMessageId` to the `AgentRun` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "ConversationStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ChatMessageRole" AS ENUM ('USER', 'ASSISTANT');

-- CreateEnum
CREATE TYPE "ChatMessageStatus" AS ENUM ('PENDING', 'STREAMING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OutboxEventStatus" AS ENUM ('PENDING', 'PROCESSING', 'PUBLISHED', 'FAILED');

-- CreateEnum
CREATE TYPE "VisibilityType" AS ENUM ('USER', 'INTERNAL');

-- CreateEnum
CREATE TYPE "ArtifactKind" AS ENUM ('PATCH', 'FILE_MANIFEST', 'WORKSPACE_SNAPSHOT', 'LOG', 'TEST_REPORT', 'ATTACHMENT');

-- CreateEnum
CREATE TYPE "ChangeSetStatus" AS ENUM ('PROPOSED', 'INTEGRATING', 'INTEGRATED', 'CONFLICTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SandboxSessionStatus" AS ENUM ('CREATING', 'RUNNING', 'PAUSED', 'STOPPED', 'EXPIRED', 'FAILED');

-- CreateEnum
CREATE TYPE "WorkspaceKind" AS ENUM ('PRIMARY', 'AGENT_BRANCH');

-- CreateEnum
CREATE TYPE "WorkspaceStatus" AS ENUM ('PREPARING', 'READY', 'BUSY', 'PAUSED', 'FAILED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ModelInvocationPurpose" AS ENUM ('AGENT_STEP', 'COMPACTION', 'MEMORY_EXTRACTION', 'SUMMARY');

-- CreateEnum
CREATE TYPE "ModelInvocationStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED', 'INCOMPLETE');

-- CreateEnum
CREATE TYPE "RunWaitingReason" AS ENUM ('CHILD_TASKS', 'USER_INPUT');

-- CreateEnum
CREATE TYPE "TaskDependencyCondition" AS ENUM ('SUCCESS');

-- CreateEnum
CREATE TYPE "ToolExecutionStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "AgentMemoryStatus" AS ENUM ('ACTIVE', 'SUPERSEDED', 'INVALIDATED');

-- CreateEnum
CREATE TYPE "AgentMemoryKind" AS ENUM ('FACT', 'DECISION', 'CONSTRAINT', 'PROGRESS', 'LESSON');

-- CreateEnum
CREATE TYPE "AgentCommunicationType" AS ENUM ('DELEGATION', 'PROGRESS', 'QUESTION', 'ANSWER', 'RESULT', 'CANCEL');

-- CreateEnum
CREATE TYPE "AgentMessageRole" AS ENUM ('SYSTEM', 'USER', 'ASSISTANT', 'TOOL');

-- CreateEnum
CREATE TYPE "AgentMessageKind" AS ENUM ('INSTRUCTION', 'TEXT', 'TOOL_CALL', 'TOOL_RESULT', 'DELEGATION_RESULT');

-- CreateEnum
CREATE TYPE "AgentExecutionPhase" AS ENUM ('PREPARING', 'MODEL', 'TOOL', 'WAITING_CHILDREN', 'FINALIZING');

-- CreateEnum
CREATE TYPE "AgentExecutionStatus" AS ENUM ('QUEUED', 'RUNNING', 'WAITING', 'COMPLETED', 'FAILED', 'CANCELLED', 'INTERRUPTED');

-- CreateEnum
CREATE TYPE "AgentInstanceRole" AS ENUM ('MAIN', 'SUBAGENT');

-- CreateEnum
CREATE TYPE "AgentInstanceStatus" AS ENUM ('ACTIVE', 'IDLE', 'RETIRED');

-- CreateEnum
CREATE TYPE "AgentTaskStatus" AS ENUM ('PENDING', 'READY', 'RUNNING', 'WAITING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "AgentRunStatus" ADD VALUE 'WAITING';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ProjectSource" ADD VALUE 'EMPTY';
ALTER TYPE "ProjectSource" ADD VALUE 'TEMPLATE';

-- DropIndex
DROP INDEX "AgentRun_projectId_idx";

-- DropIndex
DROP INDEX "AgentRun_status_idx";

-- AlterTable
ALTER TABLE "AgentRun" DROP COLUMN "error",
DROP COLUMN "sandboxId",
ADD COLUMN     "cancelRequestedAt" TIMESTAMP(3),
ADD COLUMN     "conversationId" TEXT NOT NULL,
ADD COLUMN     "errorCode" TEXT,
ADD COLUMN     "errorMessage" TEXT,
ADD COLUMN     "finalMessageId" TEXT,
ADD COLUMN     "finishedAt" TIMESTAMP(3),
ADD COLUMN     "maxAgentCount" INTEGER NOT NULL,
ADD COLUMN     "maxCost" DECIMAL(18,8) NOT NULL,
ADD COLUMN     "maxDepth" INTEGER NOT NULL DEFAULT 4,
ADD COLUMN     "maxDurationMs" INTEGER NOT NULL,
ADD COLUMN     "maxTokens" BIGINT NOT NULL,
ADD COLUMN     "startedAt" TIMESTAMP(3),
ADD COLUMN     "triggerMessageId" TEXT NOT NULL,
ADD COLUMN     "waitingReason" "RunWaitingReason";

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "templateId" TEXT;

-- CreateTable
CREATE TABLE "Conversation" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "ConversationStatus" NOT NULL DEFAULT 'ACTIVE',
    "activeRunId" TEXT,
    "nextEventSequence" BIGINT NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatMessage" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "runId" TEXT,
    "role" "ChatMessageRole" NOT NULL,
    "content" JSONB NOT NULL,
    "status" "ChatMessageStatus" NOT NULL DEFAULT 'PENDING',
    "clientMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentDefinition" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "description" TEXT,
    "systemPrompt" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "allowedTools" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "defaultBudgets" JSONB NOT NULL DEFAULT '{}',
    "canDelegate" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentInstance" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "definitionId" TEXT NOT NULL,
    "parentAgentId" TEXT,
    "role" "AgentInstanceRole" NOT NULL,
    "name" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "depth" INTEGER NOT NULL,
    "status" "AgentInstanceStatus" NOT NULL DEFAULT 'ACTIVE',
    "nextMessageSequence" BIGINT NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retiredAt" TIMESTAMP(3),

    CONSTRAINT "AgentInstance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentTask" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "parentTaskId" TEXT,
    "assignedAgentId" TEXT,
    "createdByAgentId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "acceptanceCriteria" TEXT,
    "status" "AgentTaskStatus" NOT NULL DEFAULT 'PENDING',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "delegationKey" TEXT NOT NULL,
    "resultSummary" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "AgentTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskDependency" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "dependsOnTaskId" TEXT NOT NULL,
    "condition" "TaskDependencyCondition" NOT NULL DEFAULT 'SUCCESS',

    CONSTRAINT "TaskDependency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentExecution" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "agentInstanceId" TEXT NOT NULL,
    "parentExecutionId" TEXT,
    "attemptNumber" INTEGER NOT NULL DEFAULT 1,
    "workspaceId" TEXT,
    "status" "AgentExecutionStatus" NOT NULL DEFAULT 'QUEUED',
    "phase" "AgentExecutionPhase" NOT NULL DEFAULT 'PREPARING',
    "workerId" TEXT,
    "leaseToken" BIGINT NOT NULL DEFAULT 0,
    "leaseExpiresAt" TIMESTAMP(3),
    "heartbeatAt" TIMESTAMP(3),
    "latestCheckpointId" TEXT,
    "effectiveConfig" JSONB NOT NULL,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentExecution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentMessage" (
    "id" TEXT NOT NULL,
    "agentInstanceId" TEXT NOT NULL,
    "executionId" TEXT NOT NULL,
    "sequence" BIGINT NOT NULL,
    "role" "AgentMessageRole" NOT NULL,
    "kind" "AgentMessageKind" NOT NULL,
    "content" JSONB NOT NULL,
    "toolExecutionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentCommunication" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "senderAgentId" TEXT NOT NULL,
    "recipientAgentId" TEXT NOT NULL,
    "senderExecutionId" TEXT NOT NULL,
    "taskId" TEXT,
    "type" "AgentCommunicationType" NOT NULL,
    "content" JSONB NOT NULL,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentCommunication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentMemory" (
    "id" TEXT NOT NULL,
    "agentInstanceId" TEXT NOT NULL,
    "kind" "AgentMemoryKind" NOT NULL,
    "key" TEXT,
    "content" TEXT NOT NULL,
    "sourceMessageId" TEXT,
    "sourceExecutionId" TEXT,
    "importance" INTEGER NOT NULL DEFAULT 0,
    "status" "AgentMemoryStatus" NOT NULL DEFAULT 'ACTIVE',
    "supersedesMemoryId" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentMemory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContextCompaction" (
    "id" TEXT NOT NULL,
    "agentInstanceId" TEXT NOT NULL,
    "executionId" TEXT NOT NULL,
    "previousCompactionId" TEXT,
    "sourceFromSequence" BIGINT NOT NULL,
    "sourceThroughSequence" BIGINT NOT NULL,
    "summary" TEXT NOT NULL,
    "summarySchemaVersion" INTEGER NOT NULL DEFAULT 1,
    "tokensBefore" BIGINT NOT NULL,
    "tokensAfter" BIGINT NOT NULL,
    "modelInvocationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContextCompaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentCheckpoint" (
    "id" TEXT NOT NULL,
    "agentInstanceId" TEXT NOT NULL,
    "executionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "phase" "AgentExecutionPhase" NOT NULL,
    "lastMessageSequence" BIGINT NOT NULL DEFAULT 0,
    "compactionId" TEXT,
    "workspaceRevisionId" TEXT,
    "state" JSONB NOT NULL DEFAULT '{}',
    "stateArtifactId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentCheckpoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ToolExecution" (
    "id" TEXT NOT NULL,
    "executionId" TEXT NOT NULL,
    "modelInvocationId" TEXT,
    "providerCallId" TEXT,
    "toolName" TEXT NOT NULL,
    "arguments" JSONB NOT NULL,
    "status" "ToolExecutionStatus" NOT NULL DEFAULT 'PENDING',
    "result" JSONB,
    "resultArtifactId" TEXT,
    "stdoutArtifactId" TEXT,
    "stderrArtifactId" TEXT,
    "exitCode" INTEGER,
    "idempotencyKey" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ToolExecution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModelInvocation" (
    "id" TEXT NOT NULL,
    "executionId" TEXT NOT NULL,
    "purpose" "ModelInvocationPurpose" NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "status" "ModelInvocationStatus" NOT NULL DEFAULT 'PENDING',
    "providerRequestId" TEXT,
    "inputTokens" BIGINT,
    "outputTokens" BIGINT,
    "cachedInputTokens" BIGINT,
    "cost" DECIMAL(18,8),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "finishReason" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ModelInvocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Workspace" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "ownerAgentId" TEXT,
    "parentWorkspaceId" TEXT,
    "kind" "WorkspaceKind" NOT NULL,
    "status" "WorkspaceStatus" NOT NULL DEFAULT 'PREPARING',
    "baseCommitSha" TEXT,
    "currentRevisionId" TEXT,
    "workingDirectory" TEXT NOT NULL DEFAULT '/home/user/workspace',
    "activeWriterExecutionId" TEXT,
    "writeLeaseToken" BIGINT NOT NULL DEFAULT 0,
    "writeLeaseExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Workspace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkspaceRevision" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "parentRevisionId" TEXT,
    "createdByExecutionId" TEXT,
    "commitSha" TEXT,
    "snapshotArtifactId" TEXT NOT NULL,
    "manifestArtifactId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkspaceRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SandboxSession" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL DEFAULT 'E2B',
    "providerSandboxId" TEXT,
    "templateId" TEXT,
    "status" "SandboxSessionStatus" NOT NULL DEFAULT 'CREATING',
    "restoredRevisionId" TEXT,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "stoppedAt" TIMESTAMP(3),
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SandboxSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeSet" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "executionId" TEXT NOT NULL,
    "sourceWorkspaceId" TEXT NOT NULL,
    "targetWorkspaceId" TEXT NOT NULL,
    "baseRevisionId" TEXT NOT NULL,
    "patchArtifactId" TEXT NOT NULL,
    "manifestArtifactId" TEXT NOT NULL,
    "status" "ChangeSetStatus" NOT NULL DEFAULT 'PROPOSED',
    "integratedRevisionId" TEXT,
    "summary" TEXT,
    "integratedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeSet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Artifact" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "runId" TEXT,
    "executionId" TEXT,
    "kind" "ArtifactKind" NOT NULL,
    "storageKey" TEXT NOT NULL,
    "contentType" TEXT,
    "size" BIGINT NOT NULL,
    "checksum" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Artifact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RunEvent" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "agentInstanceId" TEXT,
    "executionId" TEXT,
    "sequence" BIGINT NOT NULL,
    "sourceEventId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "visibility" "VisibilityType" NOT NULL DEFAULT 'INTERNAL',
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RunEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "aggregateId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "deduplicationKey" TEXT NOT NULL,
    "status" "OutboxEventStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockToken" TEXT,
    "lockedUntil" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_AllowedAgentDefinitions" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_AllowedAgentDefinitions_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateTable
CREATE TABLE "_CommunicationArtifacts" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_CommunicationArtifacts_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE UNIQUE INDEX "Conversation_activeRunId_key" ON "Conversation"("activeRunId");

-- CreateIndex
CREATE INDEX "Conversation_projectId_updatedAt_idx" ON "Conversation"("projectId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Conversation_id_projectId_key" ON "Conversation"("id", "projectId");

-- CreateIndex
CREATE INDEX "ChatMessage_conversationId_createdAt_id_idx" ON "ChatMessage"("conversationId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "ChatMessage_runId_idx" ON "ChatMessage"("runId");

-- CreateIndex
CREATE UNIQUE INDEX "ChatMessage_conversationId_clientMessageId_key" ON "ChatMessage"("conversationId", "clientMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentDefinition_name_version_key" ON "AgentDefinition"("name", "version");

-- CreateIndex
CREATE INDEX "AgentInstance_conversationId_status_idx" ON "AgentInstance"("conversationId", "status");

-- CreateIndex
CREATE INDEX "AgentInstance_definitionId_idx" ON "AgentInstance"("definitionId");

-- CreateIndex
CREATE INDEX "AgentInstance_parentAgentId_conversationId_idx" ON "AgentInstance"("parentAgentId", "conversationId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentInstance_id_conversationId_key" ON "AgentInstance"("id", "conversationId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentInstance_one_main_per_conversation" ON "AgentInstance"("conversationId") WHERE ("role" = 'MAIN');

-- CreateIndex
CREATE INDEX "AgentTask_runId_status_priority_idx" ON "AgentTask"("runId", "status", "priority");

-- CreateIndex
CREATE INDEX "AgentTask_parentTaskId_runId_idx" ON "AgentTask"("parentTaskId", "runId");

-- CreateIndex
CREATE INDEX "AgentTask_assignedAgentId_status_idx" ON "AgentTask"("assignedAgentId", "status");

-- CreateIndex
CREATE INDEX "AgentTask_createdByAgentId_idx" ON "AgentTask"("createdByAgentId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentTask_id_runId_key" ON "AgentTask"("id", "runId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentTask_runId_createdByAgentId_delegationKey_key" ON "AgentTask"("runId", "createdByAgentId", "delegationKey");

-- CreateIndex
CREATE INDEX "TaskDependency_dependsOnTaskId_runId_idx" ON "TaskDependency"("dependsOnTaskId", "runId");

-- CreateIndex
CREATE INDEX "TaskDependency_runId_idx" ON "TaskDependency"("runId");

-- CreateIndex
CREATE UNIQUE INDEX "TaskDependency_taskId_dependsOnTaskId_key" ON "TaskDependency"("taskId", "dependsOnTaskId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentExecution_latestCheckpointId_key" ON "AgentExecution"("latestCheckpointId");

-- CreateIndex
CREATE INDEX "AgentExecution_runId_status_idx" ON "AgentExecution"("runId", "status");

-- CreateIndex
CREATE INDEX "AgentExecution_agentInstanceId_createdAt_idx" ON "AgentExecution"("agentInstanceId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentExecution_parentExecutionId_runId_idx" ON "AgentExecution"("parentExecutionId", "runId");

-- CreateIndex
CREATE INDEX "AgentExecution_workspaceId_idx" ON "AgentExecution"("workspaceId");

-- CreateIndex
CREATE INDEX "AgentExecution_status_leaseExpiresAt_idx" ON "AgentExecution"("status", "leaseExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "AgentExecution_id_runId_key" ON "AgentExecution"("id", "runId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentExecution_id_agentInstanceId_key" ON "AgentExecution"("id", "agentInstanceId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentExecution_taskId_attemptNumber_key" ON "AgentExecution"("taskId", "attemptNumber");

-- CreateIndex
CREATE UNIQUE INDEX "AgentExecution_one_active_per_task" ON "AgentExecution"("taskId") WHERE ("status" IN ('QUEUED', 'RUNNING', 'WAITING'));

-- CreateIndex
CREATE INDEX "AgentMessage_executionId_sequence_idx" ON "AgentMessage"("executionId", "sequence");

-- CreateIndex
CREATE INDEX "AgentMessage_toolExecutionId_idx" ON "AgentMessage"("toolExecutionId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentMessage_agentInstanceId_sequence_key" ON "AgentMessage"("agentInstanceId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "AgentMessage_id_agentInstanceId_key" ON "AgentMessage"("id", "agentInstanceId");

-- CreateIndex
CREATE INDEX "AgentCommunication_runId_createdAt_idx" ON "AgentCommunication"("runId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentCommunication_senderAgentId_idx" ON "AgentCommunication"("senderAgentId");

-- CreateIndex
CREATE INDEX "AgentCommunication_recipientAgentId_deliveredAt_createdAt_idx" ON "AgentCommunication"("recipientAgentId", "deliveredAt", "createdAt");

-- CreateIndex
CREATE INDEX "AgentCommunication_senderExecutionId_runId_idx" ON "AgentCommunication"("senderExecutionId", "runId");

-- CreateIndex
CREATE INDEX "AgentCommunication_taskId_runId_idx" ON "AgentCommunication"("taskId", "runId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentMemory_supersedesMemoryId_key" ON "AgentMemory"("supersedesMemoryId");

-- CreateIndex
CREATE INDEX "AgentMemory_agentInstanceId_status_importance_idx" ON "AgentMemory"("agentInstanceId", "status", "importance");

-- CreateIndex
CREATE INDEX "AgentMemory_sourceMessageId_idx" ON "AgentMemory"("sourceMessageId");

-- CreateIndex
CREATE INDEX "AgentMemory_sourceExecutionId_idx" ON "AgentMemory"("sourceExecutionId");

-- CreateIndex
CREATE INDEX "AgentMemory_expiresAt_idx" ON "AgentMemory"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "AgentMemory_one_active_key_per_agent" ON "AgentMemory"("agentInstanceId", "key") WHERE ("status" = 'ACTIVE');

-- CreateIndex
CREATE UNIQUE INDEX "AgentMemory_id_agentInstanceId_key" ON "AgentMemory"("id", "agentInstanceId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentMemory_supersedesMemoryId_agentInstanceId_key" ON "AgentMemory"("supersedesMemoryId", "agentInstanceId");

-- CreateIndex
CREATE INDEX "ContextCompaction_agentInstanceId_createdAt_idx" ON "ContextCompaction"("agentInstanceId", "createdAt");

-- CreateIndex
CREATE INDEX "ContextCompaction_executionId_idx" ON "ContextCompaction"("executionId");

-- CreateIndex
CREATE INDEX "ContextCompaction_previousCompactionId_idx" ON "ContextCompaction"("previousCompactionId");

-- CreateIndex
CREATE INDEX "ContextCompaction_modelInvocationId_idx" ON "ContextCompaction"("modelInvocationId");

-- CreateIndex
CREATE UNIQUE INDEX "ContextCompaction_id_agentInstanceId_key" ON "ContextCompaction"("id", "agentInstanceId");

-- CreateIndex
CREATE INDEX "AgentCheckpoint_agentInstanceId_idx" ON "AgentCheckpoint"("agentInstanceId");

-- CreateIndex
CREATE INDEX "AgentCheckpoint_compactionId_idx" ON "AgentCheckpoint"("compactionId");

-- CreateIndex
CREATE INDEX "AgentCheckpoint_workspaceRevisionId_idx" ON "AgentCheckpoint"("workspaceRevisionId");

-- CreateIndex
CREATE INDEX "AgentCheckpoint_stateArtifactId_idx" ON "AgentCheckpoint"("stateArtifactId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentCheckpoint_executionId_version_key" ON "AgentCheckpoint"("executionId", "version");

-- CreateIndex
CREATE INDEX "ToolExecution_executionId_status_idx" ON "ToolExecution"("executionId", "status");

-- CreateIndex
CREATE INDEX "ToolExecution_resultArtifactId_idx" ON "ToolExecution"("resultArtifactId");

-- CreateIndex
CREATE INDEX "ToolExecution_stdoutArtifactId_idx" ON "ToolExecution"("stdoutArtifactId");

-- CreateIndex
CREATE INDEX "ToolExecution_stderrArtifactId_idx" ON "ToolExecution"("stderrArtifactId");

-- CreateIndex
CREATE UNIQUE INDEX "ToolExecution_executionId_idempotencyKey_key" ON "ToolExecution"("executionId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "ToolExecution_id_executionId_key" ON "ToolExecution"("id", "executionId");

-- CreateIndex
CREATE UNIQUE INDEX "ToolExecution_modelInvocationId_providerCallId_key" ON "ToolExecution"("modelInvocationId", "providerCallId");

-- CreateIndex
CREATE INDEX "ModelInvocation_executionId_createdAt_idx" ON "ModelInvocation"("executionId", "createdAt");

-- CreateIndex
CREATE INDEX "ModelInvocation_status_idx" ON "ModelInvocation"("status");

-- CreateIndex
CREATE INDEX "ModelInvocation_provider_providerRequestId_idx" ON "ModelInvocation"("provider", "providerRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "ModelInvocation_id_executionId_key" ON "ModelInvocation"("id", "executionId");

-- CreateIndex
CREATE UNIQUE INDEX "Workspace_currentRevisionId_key" ON "Workspace"("currentRevisionId");

-- CreateIndex
CREATE INDEX "Workspace_conversationId_status_idx" ON "Workspace"("conversationId", "status");

-- CreateIndex
CREATE INDEX "Workspace_ownerAgentId_conversationId_idx" ON "Workspace"("ownerAgentId", "conversationId");

-- CreateIndex
CREATE INDEX "Workspace_parentWorkspaceId_conversationId_idx" ON "Workspace"("parentWorkspaceId", "conversationId");

-- CreateIndex
CREATE INDEX "Workspace_activeWriterExecutionId_idx" ON "Workspace"("activeWriterExecutionId");

-- CreateIndex
CREATE INDEX "Workspace_status_writeLeaseExpiresAt_idx" ON "Workspace"("status", "writeLeaseExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Workspace_id_conversationId_key" ON "Workspace"("id", "conversationId");

-- CreateIndex
CREATE UNIQUE INDEX "Workspace_one_primary_per_conversation" ON "Workspace"("conversationId") WHERE ("kind" = 'PRIMARY');

-- CreateIndex
CREATE INDEX "WorkspaceRevision_workspaceId_createdAt_idx" ON "WorkspaceRevision"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "WorkspaceRevision_parentRevisionId_workspaceId_idx" ON "WorkspaceRevision"("parentRevisionId", "workspaceId");

-- CreateIndex
CREATE INDEX "WorkspaceRevision_createdByExecutionId_idx" ON "WorkspaceRevision"("createdByExecutionId");

-- CreateIndex
CREATE INDEX "WorkspaceRevision_snapshotArtifactId_idx" ON "WorkspaceRevision"("snapshotArtifactId");

-- CreateIndex
CREATE INDEX "WorkspaceRevision_manifestArtifactId_idx" ON "WorkspaceRevision"("manifestArtifactId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceRevision_id_workspaceId_key" ON "WorkspaceRevision"("id", "workspaceId");

-- CreateIndex
CREATE INDEX "SandboxSession_workspaceId_createdAt_idx" ON "SandboxSession"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "SandboxSession_restoredRevisionId_workspaceId_idx" ON "SandboxSession"("restoredRevisionId", "workspaceId");

-- CreateIndex
CREATE INDEX "SandboxSession_status_expiresAt_idx" ON "SandboxSession"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "SandboxSession_providerId_providerSandboxId_key" ON "SandboxSession"("providerId", "providerSandboxId");

-- CreateIndex
CREATE UNIQUE INDEX "SandboxSession_one_live_per_workspace" ON "SandboxSession"("workspaceId") WHERE ("status" IN ('CREATING', 'RUNNING', 'PAUSED'));

-- CreateIndex
CREATE INDEX "ChangeSet_runId_status_idx" ON "ChangeSet"("runId", "status");

-- CreateIndex
CREATE INDEX "ChangeSet_executionId_runId_idx" ON "ChangeSet"("executionId", "runId");

-- CreateIndex
CREATE INDEX "ChangeSet_sourceWorkspaceId_idx" ON "ChangeSet"("sourceWorkspaceId");

-- CreateIndex
CREATE INDEX "ChangeSet_targetWorkspaceId_status_idx" ON "ChangeSet"("targetWorkspaceId", "status");

-- CreateIndex
CREATE INDEX "ChangeSet_baseRevisionId_targetWorkspaceId_idx" ON "ChangeSet"("baseRevisionId", "targetWorkspaceId");

-- CreateIndex
CREATE INDEX "ChangeSet_integratedRevisionId_targetWorkspaceId_idx" ON "ChangeSet"("integratedRevisionId", "targetWorkspaceId");

-- CreateIndex
CREATE INDEX "ChangeSet_patchArtifactId_idx" ON "ChangeSet"("patchArtifactId");

-- CreateIndex
CREATE INDEX "ChangeSet_manifestArtifactId_idx" ON "ChangeSet"("manifestArtifactId");

-- CreateIndex
CREATE UNIQUE INDEX "Artifact_storageKey_key" ON "Artifact"("storageKey");

-- CreateIndex
CREATE INDEX "Artifact_projectId_createdAt_idx" ON "Artifact"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "Artifact_runId_idx" ON "Artifact"("runId");

-- CreateIndex
CREATE INDEX "Artifact_executionId_idx" ON "Artifact"("executionId");

-- CreateIndex
CREATE UNIQUE INDEX "RunEvent_sourceEventId_key" ON "RunEvent"("sourceEventId");

-- CreateIndex
CREATE INDEX "RunEvent_conversationId_visibility_sequence_idx" ON "RunEvent"("conversationId", "visibility", "sequence");

-- CreateIndex
CREATE INDEX "RunEvent_runId_sequence_idx" ON "RunEvent"("runId", "sequence");

-- CreateIndex
CREATE INDEX "RunEvent_agentInstanceId_idx" ON "RunEvent"("agentInstanceId");

-- CreateIndex
CREATE INDEX "RunEvent_executionId_idx" ON "RunEvent"("executionId");

-- CreateIndex
CREATE UNIQUE INDEX "RunEvent_conversationId_sequence_key" ON "RunEvent"("conversationId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxEvent_deduplicationKey_key" ON "OutboxEvent"("deduplicationKey");

-- CreateIndex
CREATE INDEX "OutboxEvent_status_availableAt_idx" ON "OutboxEvent"("status", "availableAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_status_lockedUntil_idx" ON "OutboxEvent"("status", "lockedUntil");

-- CreateIndex
CREATE INDEX "OutboxEvent_type_aggregateId_idx" ON "OutboxEvent"("type", "aggregateId");

-- CreateIndex
CREATE INDEX "_AllowedAgentDefinitions_B_index" ON "_AllowedAgentDefinitions"("B");

-- CreateIndex
CREATE INDEX "_CommunicationArtifacts_B_index" ON "_CommunicationArtifacts"("B");

-- CreateIndex
CREATE UNIQUE INDEX "AgentRun_triggerMessageId_key" ON "AgentRun"("triggerMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentRun_finalMessageId_key" ON "AgentRun"("finalMessageId");

-- CreateIndex
CREATE INDEX "AgentRun_projectId_createdAt_idx" ON "AgentRun"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentRun_conversationId_createdAt_idx" ON "AgentRun"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentRun_status_createdAt_idx" ON "AgentRun"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AgentRun_one_active_per_conversation" ON "AgentRun"("conversationId") WHERE ("status" IN ('QUEUED', 'STARTING', 'RUNNING', 'WAITING'));

-- CreateIndex
CREATE UNIQUE INDEX "AgentRun_id_conversationId_key" ON "AgentRun"("id", "conversationId");

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_activeRunId_fkey" FOREIGN KEY ("activeRunId") REFERENCES "AgentRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AgentRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_triggerMessageId_fkey" FOREIGN KEY ("triggerMessageId") REFERENCES "ChatMessage"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_finalMessageId_fkey" FOREIGN KEY ("finalMessageId") REFERENCES "ChatMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_conversationId_projectId_fkey" FOREIGN KEY ("conversationId", "projectId") REFERENCES "Conversation"("id", "projectId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentInstance" ADD CONSTRAINT "AgentInstance_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentInstance" ADD CONSTRAINT "AgentInstance_definitionId_fkey" FOREIGN KEY ("definitionId") REFERENCES "AgentDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentInstance" ADD CONSTRAINT "AgentInstance_parentAgentId_conversationId_fkey" FOREIGN KEY ("parentAgentId", "conversationId") REFERENCES "AgentInstance"("id", "conversationId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentTask" ADD CONSTRAINT "AgentTask_runId_conversationId_fkey" FOREIGN KEY ("runId", "conversationId") REFERENCES "AgentRun"("id", "conversationId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentTask" ADD CONSTRAINT "AgentTask_parentTaskId_runId_fkey" FOREIGN KEY ("parentTaskId", "runId") REFERENCES "AgentTask"("id", "runId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentTask" ADD CONSTRAINT "AgentTask_assignedAgentId_conversationId_fkey" FOREIGN KEY ("assignedAgentId", "conversationId") REFERENCES "AgentInstance"("id", "conversationId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentTask" ADD CONSTRAINT "AgentTask_createdByAgentId_conversationId_fkey" FOREIGN KEY ("createdByAgentId", "conversationId") REFERENCES "AgentInstance"("id", "conversationId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TaskDependency" ADD CONSTRAINT "TaskDependency_taskId_runId_fkey" FOREIGN KEY ("taskId", "runId") REFERENCES "AgentTask"("id", "runId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TaskDependency" ADD CONSTRAINT "TaskDependency_dependsOnTaskId_runId_fkey" FOREIGN KEY ("dependsOnTaskId", "runId") REFERENCES "AgentTask"("id", "runId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentExecution" ADD CONSTRAINT "AgentExecution_runId_conversationId_fkey" FOREIGN KEY ("runId", "conversationId") REFERENCES "AgentRun"("id", "conversationId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentExecution" ADD CONSTRAINT "AgentExecution_taskId_runId_fkey" FOREIGN KEY ("taskId", "runId") REFERENCES "AgentTask"("id", "runId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentExecution" ADD CONSTRAINT "AgentExecution_agentInstanceId_conversationId_fkey" FOREIGN KEY ("agentInstanceId", "conversationId") REFERENCES "AgentInstance"("id", "conversationId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentExecution" ADD CONSTRAINT "AgentExecution_parentExecutionId_runId_fkey" FOREIGN KEY ("parentExecutionId", "runId") REFERENCES "AgentExecution"("id", "runId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentExecution" ADD CONSTRAINT "AgentExecution_workspaceId_conversationId_fkey" FOREIGN KEY ("workspaceId", "conversationId") REFERENCES "Workspace"("id", "conversationId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentExecution" ADD CONSTRAINT "AgentExecution_latestCheckpointId_fkey" FOREIGN KEY ("latestCheckpointId") REFERENCES "AgentCheckpoint"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMessage" ADD CONSTRAINT "AgentMessage_agentInstanceId_fkey" FOREIGN KEY ("agentInstanceId") REFERENCES "AgentInstance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMessage" ADD CONSTRAINT "AgentMessage_executionId_agentInstanceId_fkey" FOREIGN KEY ("executionId", "agentInstanceId") REFERENCES "AgentExecution"("id", "agentInstanceId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentMessage" ADD CONSTRAINT "AgentMessage_toolExecutionId_executionId_fkey" FOREIGN KEY ("toolExecutionId", "executionId") REFERENCES "ToolExecution"("id", "executionId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentCommunication" ADD CONSTRAINT "AgentCommunication_runId_conversationId_fkey" FOREIGN KEY ("runId", "conversationId") REFERENCES "AgentRun"("id", "conversationId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentCommunication" ADD CONSTRAINT "AgentCommunication_senderAgentId_conversationId_fkey" FOREIGN KEY ("senderAgentId", "conversationId") REFERENCES "AgentInstance"("id", "conversationId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentCommunication" ADD CONSTRAINT "AgentCommunication_recipientAgentId_conversationId_fkey" FOREIGN KEY ("recipientAgentId", "conversationId") REFERENCES "AgentInstance"("id", "conversationId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentCommunication" ADD CONSTRAINT "AgentCommunication_senderExecutionId_runId_fkey" FOREIGN KEY ("senderExecutionId", "runId") REFERENCES "AgentExecution"("id", "runId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentCommunication" ADD CONSTRAINT "AgentCommunication_taskId_runId_fkey" FOREIGN KEY ("taskId", "runId") REFERENCES "AgentTask"("id", "runId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentMemory" ADD CONSTRAINT "AgentMemory_agentInstanceId_fkey" FOREIGN KEY ("agentInstanceId") REFERENCES "AgentInstance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMemory" ADD CONSTRAINT "AgentMemory_sourceMessageId_agentInstanceId_fkey" FOREIGN KEY ("sourceMessageId", "agentInstanceId") REFERENCES "AgentMessage"("id", "agentInstanceId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentMemory" ADD CONSTRAINT "AgentMemory_sourceExecutionId_agentInstanceId_fkey" FOREIGN KEY ("sourceExecutionId", "agentInstanceId") REFERENCES "AgentExecution"("id", "agentInstanceId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentMemory" ADD CONSTRAINT "AgentMemory_supersedesMemoryId_agentInstanceId_fkey" FOREIGN KEY ("supersedesMemoryId", "agentInstanceId") REFERENCES "AgentMemory"("id", "agentInstanceId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ContextCompaction" ADD CONSTRAINT "ContextCompaction_agentInstanceId_fkey" FOREIGN KEY ("agentInstanceId") REFERENCES "AgentInstance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContextCompaction" ADD CONSTRAINT "ContextCompaction_executionId_agentInstanceId_fkey" FOREIGN KEY ("executionId", "agentInstanceId") REFERENCES "AgentExecution"("id", "agentInstanceId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ContextCompaction" ADD CONSTRAINT "ContextCompaction_previousCompactionId_agentInstanceId_fkey" FOREIGN KEY ("previousCompactionId", "agentInstanceId") REFERENCES "ContextCompaction"("id", "agentInstanceId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ContextCompaction" ADD CONSTRAINT "ContextCompaction_modelInvocationId_executionId_fkey" FOREIGN KEY ("modelInvocationId", "executionId") REFERENCES "ModelInvocation"("id", "executionId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentCheckpoint" ADD CONSTRAINT "AgentCheckpoint_agentInstanceId_fkey" FOREIGN KEY ("agentInstanceId") REFERENCES "AgentInstance"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentCheckpoint" ADD CONSTRAINT "AgentCheckpoint_executionId_agentInstanceId_fkey" FOREIGN KEY ("executionId", "agentInstanceId") REFERENCES "AgentExecution"("id", "agentInstanceId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentCheckpoint" ADD CONSTRAINT "AgentCheckpoint_compactionId_agentInstanceId_fkey" FOREIGN KEY ("compactionId", "agentInstanceId") REFERENCES "ContextCompaction"("id", "agentInstanceId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AgentCheckpoint" ADD CONSTRAINT "AgentCheckpoint_workspaceRevisionId_fkey" FOREIGN KEY ("workspaceRevisionId") REFERENCES "WorkspaceRevision"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentCheckpoint" ADD CONSTRAINT "AgentCheckpoint_stateArtifactId_fkey" FOREIGN KEY ("stateArtifactId") REFERENCES "Artifact"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolExecution" ADD CONSTRAINT "ToolExecution_executionId_fkey" FOREIGN KEY ("executionId") REFERENCES "AgentExecution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolExecution" ADD CONSTRAINT "ToolExecution_modelInvocationId_executionId_fkey" FOREIGN KEY ("modelInvocationId", "executionId") REFERENCES "ModelInvocation"("id", "executionId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ToolExecution" ADD CONSTRAINT "ToolExecution_resultArtifactId_fkey" FOREIGN KEY ("resultArtifactId") REFERENCES "Artifact"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolExecution" ADD CONSTRAINT "ToolExecution_stdoutArtifactId_fkey" FOREIGN KEY ("stdoutArtifactId") REFERENCES "Artifact"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolExecution" ADD CONSTRAINT "ToolExecution_stderrArtifactId_fkey" FOREIGN KEY ("stderrArtifactId") REFERENCES "Artifact"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModelInvocation" ADD CONSTRAINT "ModelInvocation_executionId_fkey" FOREIGN KEY ("executionId") REFERENCES "AgentExecution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Workspace" ADD CONSTRAINT "Workspace_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Workspace" ADD CONSTRAINT "Workspace_ownerAgentId_conversationId_fkey" FOREIGN KEY ("ownerAgentId", "conversationId") REFERENCES "AgentInstance"("id", "conversationId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Workspace" ADD CONSTRAINT "Workspace_parentWorkspaceId_conversationId_fkey" FOREIGN KEY ("parentWorkspaceId", "conversationId") REFERENCES "Workspace"("id", "conversationId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Workspace" ADD CONSTRAINT "Workspace_currentRevisionId_fkey" FOREIGN KEY ("currentRevisionId") REFERENCES "WorkspaceRevision"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Workspace" ADD CONSTRAINT "Workspace_activeWriterExecutionId_fkey" FOREIGN KEY ("activeWriterExecutionId") REFERENCES "AgentExecution"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspaceRevision" ADD CONSTRAINT "WorkspaceRevision_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspaceRevision" ADD CONSTRAINT "WorkspaceRevision_parentRevisionId_workspaceId_fkey" FOREIGN KEY ("parentRevisionId", "workspaceId") REFERENCES "WorkspaceRevision"("id", "workspaceId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "WorkspaceRevision" ADD CONSTRAINT "WorkspaceRevision_createdByExecutionId_fkey" FOREIGN KEY ("createdByExecutionId") REFERENCES "AgentExecution"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspaceRevision" ADD CONSTRAINT "WorkspaceRevision_snapshotArtifactId_fkey" FOREIGN KEY ("snapshotArtifactId") REFERENCES "Artifact"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspaceRevision" ADD CONSTRAINT "WorkspaceRevision_manifestArtifactId_fkey" FOREIGN KEY ("manifestArtifactId") REFERENCES "Artifact"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SandboxSession" ADD CONSTRAINT "SandboxSession_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SandboxSession" ADD CONSTRAINT "SandboxSession_restoredRevisionId_workspaceId_fkey" FOREIGN KEY ("restoredRevisionId", "workspaceId") REFERENCES "WorkspaceRevision"("id", "workspaceId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ChangeSet" ADD CONSTRAINT "ChangeSet_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AgentRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeSet" ADD CONSTRAINT "ChangeSet_executionId_runId_fkey" FOREIGN KEY ("executionId", "runId") REFERENCES "AgentExecution"("id", "runId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ChangeSet" ADD CONSTRAINT "ChangeSet_sourceWorkspaceId_fkey" FOREIGN KEY ("sourceWorkspaceId") REFERENCES "Workspace"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeSet" ADD CONSTRAINT "ChangeSet_targetWorkspaceId_fkey" FOREIGN KEY ("targetWorkspaceId") REFERENCES "Workspace"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeSet" ADD CONSTRAINT "ChangeSet_baseRevisionId_targetWorkspaceId_fkey" FOREIGN KEY ("baseRevisionId", "targetWorkspaceId") REFERENCES "WorkspaceRevision"("id", "workspaceId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ChangeSet" ADD CONSTRAINT "ChangeSet_patchArtifactId_fkey" FOREIGN KEY ("patchArtifactId") REFERENCES "Artifact"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeSet" ADD CONSTRAINT "ChangeSet_manifestArtifactId_fkey" FOREIGN KEY ("manifestArtifactId") REFERENCES "Artifact"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeSet" ADD CONSTRAINT "ChangeSet_integratedRevisionId_targetWorkspaceId_fkey" FOREIGN KEY ("integratedRevisionId", "targetWorkspaceId") REFERENCES "WorkspaceRevision"("id", "workspaceId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Artifact" ADD CONSTRAINT "Artifact_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Artifact" ADD CONSTRAINT "Artifact_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AgentRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Artifact" ADD CONSTRAINT "Artifact_executionId_fkey" FOREIGN KEY ("executionId") REFERENCES "AgentExecution"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RunEvent" ADD CONSTRAINT "RunEvent_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RunEvent" ADD CONSTRAINT "RunEvent_runId_conversationId_fkey" FOREIGN KEY ("runId", "conversationId") REFERENCES "AgentRun"("id", "conversationId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "RunEvent" ADD CONSTRAINT "RunEvent_agentInstanceId_conversationId_fkey" FOREIGN KEY ("agentInstanceId", "conversationId") REFERENCES "AgentInstance"("id", "conversationId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "RunEvent" ADD CONSTRAINT "RunEvent_executionId_runId_fkey" FOREIGN KEY ("executionId", "runId") REFERENCES "AgentExecution"("id", "runId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "_AllowedAgentDefinitions" ADD CONSTRAINT "_AllowedAgentDefinitions_A_fkey" FOREIGN KEY ("A") REFERENCES "AgentDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_AllowedAgentDefinitions" ADD CONSTRAINT "_AllowedAgentDefinitions_B_fkey" FOREIGN KEY ("B") REFERENCES "AgentDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_CommunicationArtifacts" ADD CONSTRAINT "_CommunicationArtifacts_A_fkey" FOREIGN KEY ("A") REFERENCES "AgentCommunication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_CommunicationArtifacts" ADD CONSTRAINT "_CommunicationArtifacts_B_fkey" FOREIGN KEY ("B") REFERENCES "Artifact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
