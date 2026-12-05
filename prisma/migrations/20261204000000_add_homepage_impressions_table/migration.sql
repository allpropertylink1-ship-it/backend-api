-- CreateTable
CREATE TABLE "homepage_impressions" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "listingType" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "shownAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "homepage_impressions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "homepage_impressions_listingId_listingType_idx" ON "homepage_impressions"("listingId", "listingType");

-- CreateIndex
CREATE INDEX "homepage_impressions_shownAt_idx" ON "homepage_impressions"("shownAt");

-- CreateIndex
CREATE INDEX "homepage_impressions_section_shownAt_idx" ON "homepage_impressions"("section", "shownAt");

-- CreateIndex
CREATE UNIQUE INDEX "homepage_impressions_listingId_listingType_section_key" ON "homepage_impressions"("listingId", "listingType", "section");
