-- CreateTable
CREATE TABLE "admins" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'SUPER_ADMIN',
    "last_login" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admins_email_key" ON "admins"("email");

-- Migrate existing admin users from users table to admins table
INSERT INTO "admins" ("id", "email", "password_hash", "full_name", "role", "created_at", "updated_at")
SELECT
    gen_random_uuid()::text,
    u."email",
    u."password_hash",
    COALESCE(u."first_name" || ' ' || u."last_name", 'Migrated Admin'),
    'SUPER_ADMIN',
    u."created_at",
    NOW()
FROM "users" u
WHERE u."role" = 'ADMIN'
  AND u."email" IS NOT NULL
  AND u."password_hash" IS NOT NULL
ON CONFLICT ("email") DO NOTHING;

-- Downgrade existing ADMIN users to APPLICANT (they are now managed via the admins table)
UPDATE "users" SET "role" = 'APPLICANT' WHERE "role" = 'ADMIN';
