/*
  Warnings:

  - A unique constraint covering the columns `[taskId]` on the table `AgentExecution` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[conversationId]` on the table `AgentRun` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[workspaceId]` on the table `SandboxSession` will be added. If there are existing duplicate values, this will fail.

*/
-- DropIndex
DROP INDEX "AgentExecution_one_active_per_task";

-- DropIndex
DROP INDEX "AgentRun_one_active_per_conversation";

-- DropIndex
DROP INDEX "SandboxSession_one_live_per_workspace";

-- AlterTable
ALTER TABLE "WorkspaceRevision" ALTER COLUMN "snapshotArtifactId" DROP NOT NULL,
ALTER COLUMN "manifestArtifactId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "AgentExecution_one_active_per_task" ON "AgentExecution"("taskId") WHERE ("status" IN ('QUEUED', 'RUNNING', 'WAITING'));

-- CreateIndex
CREATE UNIQUE INDEX "AgentRun_one_active_per_conversation" ON "AgentRun"("conversationId") WHERE ("status" IN ('QUEUED', 'STARTING', 'RUNNING', 'WAITING'));

-- CreateIndex
CREATE UNIQUE INDEX "SandboxSession_one_live_per_workspace" ON "SandboxSession"("workspaceId") WHERE ("status" IN ('CREATING', 'RUNNING', 'PAUSED'));
