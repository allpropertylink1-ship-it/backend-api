-- Deduplicate User phones - keep first (oldest) verified, or oldest overall
-- Set phone to NULL for duplicates
WITH ranked_users AS (
  SELECT 
    id,
    phone,
    "phoneVerified",
    "createdAt",
    ROW_NUMBER() OVER (
      PARTITION BY phone 
      ORDER BY 
        CASE WHEN "phoneVerified" THEN 0 ELSE 1 END,
        "createdAt" ASC
    ) as rn
  FROM "User"
  WHERE phone IS NOT NULL
)
UPDATE "User" u
SET phone = NULL
FROM ranked_users ru
WHERE u.id = ru.id AND ru.rn > 1;

-- Deduplicate AplAgent phones - keep first (oldest)
WITH ranked_agents AS (
  SELECT 
    id,
    phone,
    "createdAt",
    ROW_NUMBER() OVER (
      PARTITION BY phone 
      ORDER BY "createdAt" ASC
    ) as rn
  FROM "AplAgent"
  WHERE phone IS NOT NULL
)
UPDATE "AplAgent" a
SET phone = NULL
FROM ranked_agents ra
WHERE a.id = ra.id AND ra.rn > 1;