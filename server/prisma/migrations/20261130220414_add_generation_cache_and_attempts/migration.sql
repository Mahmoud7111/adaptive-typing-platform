-- AlterTable
ALTER TABLE "KeyStat" ALTER COLUMN "lastReviewAt" SET DATA TYPE TIMESTAMP(3),
ALTER COLUMN "nextReviewAt" SET DATA TYPE TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PracticeText" (
    "id" UUID NOT NULL,
    "cacheKey" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "specVersion" TEXT NOT NULL,
    "contentVersion" TEXT NOT NULL,
    "validationVersion" TEXT NOT NULL,
    "settingsVersion" TEXT NOT NULL,
    "cacheVersion" TEXT NOT NULL,
    "spec" JSONB NOT NULL,
    "relaxations" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PracticeText_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GenerationAttempt" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "sessionId" UUID,
    "cacheKey" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT,
    "attemptNumber" INTEGER NOT NULL DEFAULT 1,
    "outcome" TEXT NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "errorCode" TEXT,
    "relaxations" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GenerationAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PracticeText_cacheKey_key" ON "PracticeText"("cacheKey");

-- CreateIndex
CREATE INDEX "PracticeText_expiresAt_idx" ON "PracticeText"("expiresAt");

-- CreateIndex
CREATE INDEX "PracticeText_contentVersion_validationVersion_settingsVersi_idx" ON "PracticeText"("contentVersion", "validationVersion", "settingsVersion");

-- CreateIndex
CREATE INDEX "GenerationAttempt_cacheKey_createdAt_idx" ON "GenerationAttempt"("cacheKey", "createdAt");

-- CreateIndex
CREATE INDEX "GenerationAttempt_userId_createdAt_idx" ON "GenerationAttempt"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "GenerationAttempt_outcome_createdAt_idx" ON "GenerationAttempt"("outcome", "createdAt");
