-- v2 Schema Migration (Task 4, Decision 0014, SYS-65, SYS-66):
-- 1. Drop retired Community Forum tables (ForumReport -> ForumPost -> ForumThread).
-- 2. Extend User for expanded registration and Google OAuth 2.0 (nullable passwordHash, googleId, authProvider, username, experienceLevel).
-- 3. Add GameScore table for signed-in arcade and contest high scores (separate from adaptive KeyStat mastery).
-- 4. Add supporting retention and audit indexes on KeystrokeLog and AdminAuditLog.

-- DropForeignKey
ALTER TABLE "ForumReport" DROP CONSTRAINT IF EXISTS "ForumReport_postId_fkey";
ALTER TABLE "ForumReport" DROP CONSTRAINT IF EXISTS "ForumReport_reporterId_fkey";
ALTER TABLE "ForumPost" DROP CONSTRAINT IF EXISTS "ForumPost_threadId_fkey";
ALTER TABLE "ForumPost" DROP CONSTRAINT IF EXISTS "ForumPost_userId_fkey";
ALTER TABLE "ForumThread" DROP CONSTRAINT IF EXISTS "ForumThread_userId_fkey";

-- DropTable
DROP TABLE IF EXISTS "ForumReport";
DROP TABLE IF EXISTS "ForumPost";
DROP TABLE IF EXISTS "ForumThread";

-- AlterTable
ALTER TABLE "User"
  ALTER COLUMN "passwordHash" DROP NOT NULL,
  ADD COLUMN "googleId" TEXT,
  ADD COLUMN "authProvider" TEXT NOT NULL DEFAULT 'local',
  ADD COLUMN "username" TEXT,
  ADD COLUMN "experienceLevel" TEXT NOT NULL DEFAULT 'beginner';

-- CreateTable
CREATE TABLE "GameScore" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "gameType" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'arcade',
    "score" INTEGER NOT NULL,
    "wpm" DOUBLE PRECISION,
    "accuracy" DOUBLE PRECISION,
    "waveReached" INTEGER,
    "seed" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GameScore_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_googleId_key" ON "User"("googleId");
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
CREATE INDEX "KeystrokeLog_expiresAt_idx" ON "KeystrokeLog"("expiresAt");
CREATE INDEX "AdminAuditLog_createdAt_idx" ON "AdminAuditLog"("createdAt");
CREATE INDEX "AdminAuditLog_adminId_createdAt_idx" ON "AdminAuditLog"("adminId", "createdAt");
CREATE INDEX "GameScore_userId_gameType_createdAt_idx" ON "GameScore"("userId", "gameType", "createdAt");
CREATE INDEX "GameScore_gameType_mode_score_idx" ON "GameScore"("gameType", "mode", "score");

-- AddForeignKey
ALTER TABLE "GameScore" ADD CONSTRAINT "GameScore_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
