-- Free social posts, optional listing link on posts/jobs, and scheduling.

CREATE TABLE "social_posts" (
    "id" TEXT NOT NULL,
    "label" TEXT,
    "body" TEXT NOT NULL,
    "images" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "link" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "social_posts_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "meta_posts" ALTER COLUMN "propertyId" DROP NOT NULL;
ALTER TABLE "meta_posts" ADD COLUMN "socialPostId" TEXT;
CREATE INDEX "meta_posts_socialPostId_idx" ON "meta_posts"("socialPostId");
ALTER TABLE "meta_posts" ADD CONSTRAINT "meta_posts_socialPostId_fkey"
    FOREIGN KEY ("socialPostId") REFERENCES "social_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "meta_share_jobs" ALTER COLUMN "propertyId" DROP NOT NULL;
ALTER TABLE "meta_share_jobs" ADD COLUMN "socialPostId" TEXT;
ALTER TABLE "meta_share_jobs" ADD COLUMN "scheduledAt" TIMESTAMP(3);
ALTER TABLE "meta_share_jobs" ADD COLUMN "captionOverride" TEXT;
CREATE INDEX "meta_share_jobs_socialPostId_idx" ON "meta_share_jobs"("socialPostId");
CREATE INDEX "meta_share_jobs_status_scheduledAt_idx" ON "meta_share_jobs"("status", "scheduledAt");
ALTER TABLE "meta_share_jobs" ADD CONSTRAINT "meta_share_jobs_socialPostId_fkey"
    FOREIGN KEY ("socialPostId") REFERENCES "social_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
