-- Move passportPhoto from kyc_documents to users
ALTER TABLE "users" ADD COLUMN "passportPhoto" TEXT;

-- Copy existing passportPhoto values (latest per user)
UPDATE "users" u
SET "passportPhoto" = sub."passportPhoto"
FROM (
  SELECT DISTINCT ON ("userId") "userId", "passportPhoto"
  FROM "kyc_documents"
  WHERE "passportPhoto" IS NOT NULL
  ORDER BY "userId", "createdAt" DESC
) sub
WHERE u."id" = sub."userId";

-- Drop passportPhoto from kyc_documents
ALTER TABLE "kyc_documents" DROP COLUMN "passportPhoto";
