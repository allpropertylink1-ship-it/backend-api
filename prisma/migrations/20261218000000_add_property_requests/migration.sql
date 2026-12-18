-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('OPEN', 'CLOSED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "RequestReportStatus" AS ENUM ('OPEN', 'REVIEWED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "ReportTargetType" AS ENUM ('REQUEST', 'RESPONSE', 'MESSAGE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'REQUEST_MATCH';
ALTER TYPE "NotificationType" ADD VALUE 'REQUEST_RESPONSE';
ALTER TYPE "NotificationType" ADD VALUE 'REQUEST_MESSAGE';

-- CreateTable
CREATE TABLE "property_requests" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "propertyType" "PropertyType" NOT NULL,
    "listingPurpose" "ListingPurpose" NOT NULL,
    "subType" TEXT,
    "pricePeriod" "PricePeriod" NOT NULL,
    "minPrice" DECIMAL(12,2),
    "maxPrice" DECIMAL(12,2),
    "currency" TEXT NOT NULL DEFAULT 'KES',
    "city" TEXT NOT NULL,
    "region" TEXT,
    "neighbourhood" TEXT,
    "country" TEXT NOT NULL DEFAULT 'Kenya',
    "bedrooms" INTEGER,
    "bathrooms" INTEGER,
    "plotSize" DECIMAL(12,2),
    "plotSizeUnit" TEXT NOT NULL DEFAULT 'SQFT',
    "features" TEXT[],
    "status" "RequestStatus" NOT NULL DEFAULT 'OPEN',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),
    "lastMatchedAt" TIMESTAMP(3),
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "hiddenAt" TIMESTAMP(3),
    "hiddenBy" TEXT,
    "hiddenReason" TEXT,
    "notifyEmail" BOOLEAN NOT NULL DEFAULT true,
    "notifySms" BOOLEAN NOT NULL DEFAULT false,
    "notifyWhatsApp" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "property_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "property_request_responses" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "responderId" TEXT NOT NULL,
    "propertyId" TEXT,
    "listingTitle" TEXT NOT NULL,
    "listingSlug" TEXT NOT NULL,
    "listingCity" TEXT NOT NULL,
    "listingPriceText" TEXT NOT NULL,
    "message" VARCHAR(500),
    "hiddenAt" TIMESTAMP(3),
    "hiddenBy" TEXT,
    "hiddenReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "property_request_responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "property_request_messages" (
    "id" TEXT NOT NULL,
    "responseId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "readAt" TIMESTAMP(3),
    "hiddenAt" TIMESTAMP(3),
    "hiddenBy" TEXT,
    "hiddenReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "property_request_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "property_request_reports" (
    "id" TEXT NOT NULL,
    "targetType" "ReportTargetType" NOT NULL,
    "targetId" TEXT NOT NULL,
    "requestId" TEXT,
    "responseId" TEXT,
    "messageId" TEXT,
    "reporterId" TEXT,
    "reason" TEXT NOT NULL,
    "status" "RequestReportStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "property_request_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "listing_match_alerts" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "listing_match_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "property_requests_slug_key" ON "property_requests"("slug");

-- CreateIndex
CREATE INDEX "property_requests_status_hiddenAt_expiresAt_idx" ON "property_requests"("status", "hiddenAt", "expiresAt");

-- CreateIndex
CREATE INDEX "property_requests_city_propertyType_listingPurpose_idx" ON "property_requests"("city", "propertyType", "listingPurpose");

-- CreateIndex
CREATE INDEX "property_requests_userId_idx" ON "property_requests"("userId");

-- CreateIndex
CREATE INDEX "property_requests_createdAt_idx" ON "property_requests"("createdAt");

-- CreateIndex
CREATE INDEX "property_request_responses_requestId_idx" ON "property_request_responses"("requestId");

-- CreateIndex
CREATE INDEX "property_request_responses_responderId_idx" ON "property_request_responses"("responderId");

-- CreateIndex
CREATE INDEX "property_request_responses_propertyId_idx" ON "property_request_responses"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "property_request_responses_requestId_propertyId_key" ON "property_request_responses"("requestId", "propertyId");

-- CreateIndex
CREATE INDEX "property_request_messages_responseId_createdAt_idx" ON "property_request_messages"("responseId", "createdAt");

-- CreateIndex
CREATE INDEX "property_request_messages_senderId_idx" ON "property_request_messages"("senderId");

-- CreateIndex
CREATE INDEX "property_request_reports_status_createdAt_idx" ON "property_request_reports"("status", "createdAt");

-- CreateIndex
CREATE INDEX "property_request_reports_targetType_targetId_idx" ON "property_request_reports"("targetType", "targetId");

-- CreateIndex
CREATE INDEX "property_request_reports_requestId_idx" ON "property_request_reports"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "property_request_reports_reporterId_targetType_targetId_key" ON "property_request_reports"("reporterId", "targetType", "targetId");

-- CreateIndex
CREATE INDEX "listing_match_alerts_userId_createdAt_idx" ON "listing_match_alerts"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "listing_match_alerts_propertyId_userId_key" ON "listing_match_alerts"("propertyId", "userId");

-- AddForeignKey
ALTER TABLE "property_requests" ADD CONSTRAINT "property_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_request_responses" ADD CONSTRAINT "property_request_responses_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "property_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_request_responses" ADD CONSTRAINT "property_request_responses_responderId_fkey" FOREIGN KEY ("responderId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_request_responses" ADD CONSTRAINT "property_request_responses_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_request_messages" ADD CONSTRAINT "property_request_messages_responseId_fkey" FOREIGN KEY ("responseId") REFERENCES "property_request_responses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_request_messages" ADD CONSTRAINT "property_request_messages_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_request_reports" ADD CONSTRAINT "property_request_reports_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "property_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_request_reports" ADD CONSTRAINT "property_request_reports_responseId_fkey" FOREIGN KEY ("responseId") REFERENCES "property_request_responses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_request_reports" ADD CONSTRAINT "property_request_reports_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "property_request_messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_request_reports" ADD CONSTRAINT "property_request_reports_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "listing_match_alerts" ADD CONSTRAINT "listing_match_alerts_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "listing_match_alerts" ADD CONSTRAINT "listing_match_alerts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

