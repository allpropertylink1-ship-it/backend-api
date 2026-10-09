/**
 * Read-only census of live users by email domain.
 * Run: npx tsx scripts/disposable-census.ts
 * No writes, no emails sent. Prints domain table for allow/block review.
 */
import { PrismaClient } from "@prisma/client"
import { extractDomain, isDisposableDomain } from "../src/lib/email-guard"

const prisma = new PrismaClient()

async function main() {
  const users = await prisma.user.findMany({
    where: { deletedAt: null, email: { not: null } },
    select: { email: true },
  })
  const counts = new Map<string, number>()
  for (const u of users) {
    const d = extractDomain(u.email ?? "")
    if (!d) continue
    counts.set(d, (counts.get(d) ?? 0) + 1)
  }
  const rows = [...counts.entries()]
    .map(([domain, count]) => ({ domain, count, disposable: isDisposableDomain(domain) }))
    .sort((a, b) => b.count - a.count)
  console.log(`Live users with email: ${users.length}, distinct domains: ${rows.length}`)
  for (const r of rows.slice(0, 50)) {
    console.log(`${r.disposable ? "BLOCK " : "allow "} ${String(r.count).padStart(5)}  ${r.domain}`)
  }
  const flagged = rows.filter((r) => r.disposable).reduce((n, r) => n + r.count, 0)
  console.log(`Flagged as disposable: ${flagged} users across ${rows.filter((r) => r.disposable).length} domains`)
  await prisma.$disconnect()
}

main().catch(async (e) => {
  console.error(e)
  await prisma.$disconnect()
  process.exit(1)
})
