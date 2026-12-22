-- CreateEnum
CREATE TYPE "ToolApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'CANCELLED', 'CONSUMED');

-- CreateTable
CREATE TABLE "ToolApproval" (
    "id" TEXT NOT NULL,
    "assistantMessageId" TEXT NOT NULL,
    "callId" TEXT NOT NULL,
    "command" TEXT NOT NULL,
    "workingDirectory" TEXT NOT NULL,
    "sandboxId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ToolApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "decidedAt" TIMESTAMP(3),
    "consumedAt" TIMESTAMP(3),

    CONSTRAINT "ToolApproval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ToolApproval_status_expiresAt_idx" ON "ToolApproval"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "ToolApproval_assistantMessageId_callId_key" ON "ToolApproval"("assistantMessageId", "callId");

-- AddForeignKey
ALTER TABLE "ToolApproval" ADD CONSTRAINT "ToolApproval_assistantMessageId_fkey" FOREIGN KEY ("assistantMessageId") REFERENCES "AgentMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
