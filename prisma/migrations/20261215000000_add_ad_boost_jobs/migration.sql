-- CreateTable
CREATE TABLE "ad_boost_jobs" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "propertyTitle" TEXT NOT NULL,
    "dailyBudget" INTEGER NOT NULL,
    "durationDays" INTEGER NOT NULL,
    "specialAdCategory" TEXT NOT NULL DEFAULT 'NONE',
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "message" TEXT,
    "error" TEXT,
    "campaignId" TEXT,
    "adminId" TEXT,
    "dismissedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "ad_boost_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ad_boost_jobs_status_idx" ON "ad_boost_jobs"("status");

-- CreateIndex
CREATE INDEX "ad_boost_jobs_dismissedAt_idx" ON "ad_boost_jobs"("dismissedAt");

-- CreateIndex
CREATE INDEX "ad_boost_jobs_createdAt_idx" ON "ad_boost_jobs"("createdAt");
