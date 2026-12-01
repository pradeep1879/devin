-- Preserve existing refresh-token hashes and make the session column compatible with Better Auth.
DROP INDEX "Session_refreshTokenHash_key";
ALTER TABLE "Session" RENAME COLUMN "refreshTokenHash" TO "token";
CREATE UNIQUE INDEX "Session_token_key" ON "Session"("token");

-- Better Auth stores provider identifiers as strings and uses `credential` with the user ID
-- for email/password accounts. Keep the account rows and password hashes intact.
DROP INDEX "Account_providerId_accountId_key";
ALTER TABLE "Account"
  ALTER COLUMN "providerId" TYPE TEXT USING lower("providerId"::text);
UPDATE "Account"
SET "accountId" = "userId"
WHERE "providerId" = 'credential';
CREATE UNIQUE INDEX "Account_providerId_accountId_key" ON "Account"("providerId", "accountId");

DROP TYPE "AuthProvider";
