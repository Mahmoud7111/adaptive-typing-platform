-- CreateTable
CREATE TABLE "JobRun" (
    "jobName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'idle',
    "claimOwner" TEXT,
    "claimExpiresAt" TIMESTAMP(3),
    "lastStartedAt" TIMESTAMP(3),
    "lastCompletedAt" TIMESTAMP(3),
    "nextRunAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkpoint" JSONB,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "lastErrorSummary" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobRun_pkey" PRIMARY KEY ("jobName")
);

-- CreateIndex
CREATE INDEX "JobRun_status_nextRunAt_idx" ON "JobRun"("status", "nextRunAt");

-- CreateIndex
CREATE INDEX "JobRun_claimExpiresAt_idx" ON "JobRun"("claimExpiresAt");
