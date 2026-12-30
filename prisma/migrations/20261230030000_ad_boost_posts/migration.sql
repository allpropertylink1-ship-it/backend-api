-- Boost existing social posts, not only listings.
ALTER TABLE "ad_boost_jobs" ALTER COLUMN "propertyId" DROP NOT NULL;
ALTER TABLE "ad_boost_jobs" ADD COLUMN IF NOT EXISTS "metaPostId" TEXT;
ALTER TABLE "ad_boost_jobs" ADD COLUMN IF NOT EXISTS "postPlatform" TEXT;
ALTER TABLE "ad_boost_jobs" ADD COLUMN IF NOT EXISTS "sourcePostId" TEXT;
CREATE INDEX IF NOT EXISTS "ad_boost_jobs_metaPostId_idx" ON "ad_boost_jobs"("metaPostId");
