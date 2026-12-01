-- AlterTable
ALTER TABLE "AgentRun" ALTER COLUMN "sandboxId" DROP NOT NULL,
ALTER COLUMN "error" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "description" TEXT;

-- AlterTable
ALTER TABLE "ProjectUpload" ADD COLUMN     "contentType" TEXT;

-- CreateIndex
CREATE INDEX "Project_githubRepositoryId_idx" ON "Project"("githubRepositoryId");
