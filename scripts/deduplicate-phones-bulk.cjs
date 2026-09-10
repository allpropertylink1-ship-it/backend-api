const { PrismaClient } = require('@prisma/client')
const prisma = new PrismaClient()

async function deduplicatePhonesBulk() {
  console.log('Starting bulk phone deduplication...')
  
  // Deduplicate User phones - keep first (oldest) verified, or oldest overall
  // Set phone to NULL for duplicates
  const userResult = await prisma.$executeRaw`
    WITH ranked_users AS (
      SELECT 
        id,
        phone,
        phoneVerified,
        createdAt,
        ROW_NUMBER() OVER (
          PARTITION BY phone 
          ORDER BY 
            CASE WHEN phoneVerified THEN 0 ELSE 1 END,
            createdAt ASC
        ) as rn
      FROM "User"
      WHERE phone IS NOT NULL
    )
    UPDATE "User" u
    SET phone = NULL
    FROM ranked_users ru
    WHERE u.id = ru.id AND ru.rn > 1
  `
  
  console.log(`User phones deduplicated: ${userResult} rows affected`)
  
  // Deduplicate AplAgent phones - keep first (oldest)
  const agentResult = await prisma.$executeRaw`
    WITH ranked_agents AS (
      SELECT 
        id,
        phone,
        createdAt,
        ROW_NUMBER() OVER (
          PARTITION BY phone 
          ORDER BY createdAt ASC
        ) as rn
      FROM "AplAgent"
      WHERE phone IS NOT NULL
    )
    UPDATE "AplAgent" a
    SET phone = NULL
    FROM ranked_agents ra
    WHERE a.id = ra.id AND ra.rn > 1
  `
  
  console.log(`Agent phones deduplicated: ${agentResult} rows affected`)
  
  console.log('Bulk phone deduplication complete!')
  await prisma.$disconnect()
}

deduplicatePhonesBulk().catch(e => {
  console.error('Error:', e)
  process.exit(1)
})