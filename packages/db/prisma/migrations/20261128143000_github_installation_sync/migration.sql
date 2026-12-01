CREATE TYPE "GithubInstallationStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'DELETED');

ALTER TABLE "GithubInstallation"
  ADD COLUMN "status" "GithubInstallationStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "htmlUrl" TEXT;

ALTER TABLE "GithubRepository"
  ADD COLUMN "isAccessible" BOOLEAN NOT NULL DEFAULT true,
  ALTER COLUMN "defaultBranch" DROP NOT NULL;

DROP INDEX "GithubRepository_repositoryId_key";
CREATE UNIQUE INDEX "GithubRepository_repositoryId_githubInstallationId_key"
  ON "GithubRepository"("repositoryId", "githubInstallationId");
