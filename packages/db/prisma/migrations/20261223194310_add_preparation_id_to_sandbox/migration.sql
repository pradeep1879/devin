/*
  Warnings:

  - Added the required column `preparationId` to the `SandboxSession` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "SandboxSession" ADD COLUMN     "preparationId" TEXT NOT NULL;
