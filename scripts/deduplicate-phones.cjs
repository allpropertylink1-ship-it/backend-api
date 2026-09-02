const { PrismaClient } = require("@prisma/client")
const prisma = new PrismaClient()

async function deduplicatePhones() {
  console.log("Starting phone deduplication...")

  // Deduplicate User model
  const userDuplicates = await prisma.user.groupBy({
    by: ["phone"],
    where: {
      phone: { not: null, not: "" }
    },
    _count: { phone: true },
    having: { phone: { _count: { gt: 1 } } }
  })

  for (const dup of userDuplicates) {
    const phone = dup.phone
    // Find the oldest record to keep
    const keep = await prisma.user.findFirst({
      where: { phone },
      orderBy: { createdAt: "asc" },
      select: { id: true }
    })
    
    if (!keep) continue
    
    console.log(`User: Found ${dup._count.phone} duplicates for phone ${phone}, keeping ${keep.id}`)

    await prisma.user.deleteMany({
      where: {
        phone,
        NOT: { id: keep.id }
      }
    })
  }

  // Deduplicate AplAgent model
  const agentDuplicates = await prisma.aplAgent.groupBy({
    by: ["phone"],
    where: {
      phone: { not: null, not: "" }
    },
    _count: { phone: true },
    having: { phone: { _count: { gt: 1 } } }
  })

  for (const dup of agentDuplicates) {
    const phone = dup.phone
    const keep = await prisma.aplAgent.findFirst({
      where: { phone },
      orderBy: { createdAt: "asc" },
      select: { id: true }
    })
    
    if (!keep) continue
    
    console.log(`AplAgent: Found ${dup._count.phone} duplicates for phone ${phone}, keeping ${keep.id}`)

    await prisma.aplAgent.deleteMany({
      where: {
        phone,
        NOT: { id: keep.id }
      }
    })
  }

  console.log("Phone deduplication complete")
  await prisma.$disconnect()
}

deduplicatePhones().catch((e) => {
  console.error("Deduplication failed:", e)
  process.exit(1)
})