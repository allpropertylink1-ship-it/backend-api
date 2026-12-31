-- Admin archive for social posts and free social posts.
ALTER TABLE "meta_posts" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3);
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3);
