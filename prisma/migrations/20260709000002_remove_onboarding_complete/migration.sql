-- Remove onboardingComplete column (business profile is handled during KYC)
ALTER TABLE "users" DROP COLUMN IF EXISTS "onboardingComplete";
