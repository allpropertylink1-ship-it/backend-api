-- Create payout_properties join table
CREATE TABLE "payout_properties" (
    "payoutId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    CONSTRAINT "payout_properties_pkey" PRIMARY KEY ("payoutId","propertyId")
);

-- AddForeignKey
ALTER TABLE "payout_properties" ADD CONSTRAINT "payout_properties_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "payouts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payout_properties" ADD CONSTRAINT "payout_properties_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
