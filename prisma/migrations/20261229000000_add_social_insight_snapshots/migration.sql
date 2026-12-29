-- CreateTable
CREATE TABLE "social_insight_snapshots" (
    "id" TEXT NOT NULL,
    "metaPostId" TEXT NOT NULL,
    "snapshotDate" TEXT NOT NULL,
    "likes" INTEGER,
    "comments" INTEGER,
    "shares" INTEGER,
    "saves" INTEGER,
    "reach" INTEGER,
    "error" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "social_insight_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "social_insight_snapshots_metaPostId_snapshotDate_key" ON "social_insight_snapshots"("metaPostId", "snapshotDate");

-- CreateIndex
CREATE INDEX "social_insight_snapshots_snapshotDate_idx" ON "social_insight_snapshots"("snapshotDate");

-- AddForeignKey
ALTER TABLE "social_insight_snapshots" ADD CONSTRAINT "social_insight_snapshots_metaPostId_fkey" FOREIGN KEY ("metaPostId") REFERENCES "meta_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
