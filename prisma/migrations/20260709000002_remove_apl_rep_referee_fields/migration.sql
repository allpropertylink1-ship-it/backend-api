-- Remove APL Representative and Referee fields (handled during KYC)
ALTER TABLE "users" DROP COLUMN IF EXISTS "aplRepName";
ALTER TABLE "users" DROP COLUMN IF EXISTS "aplRepPhone";
ALTER TABLE "users" DROP COLUMN IF EXISTS "refereeName";
ALTER TABLE "users" DROP COLUMN IF EXISTS "refereePhone";
ALTER TABLE "users" DROP COLUMN IF EXISTS "refereeLocation";
