-- CreateTable
CREATE TABLE "meta_posts" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "postUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "meta_posts_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "meta_posts" ADD CONSTRAINT "meta_posts_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "meta_posts_propertyId_idx" ON "meta_posts"("propertyId");

-- CreateIndex
CREATE INDEX "meta_posts_platform_idx" ON "meta_posts"("platform");
