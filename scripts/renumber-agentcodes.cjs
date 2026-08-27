// One-shot prod fix: renumber APL agent codes to close the gap left by
// removing the test rep (APL-REV-008-08/26 deleted). Keeps the same ordering
// as fix-agentcodes.cjs (Gitonga Wathanga first, then alphabetical by first
// name) so codes become contiguous 001-010. Assigns in ascending new-code
// order so every target code is vacated (by the previous remap) before it is
// taken, and remaps users.referredByAgentCode old->new in the same pass.
const { PrismaClient } = require("@prisma/client")

const prisma = new PrismaClient()

async function main() {
  const agents = await prisma.aplAgent.findMany({ orderBy: { fullName: "asc" } })

  const gitonga = agents.find((a) => a.fullName.toLowerCase().startsWith("gitonga"))
  const rest = agents
    .filter((a) => a !== gitonga)
    .sort((a, b) => {
      const fa = a.fullName.split(" ")[0].toLowerCase()
      const fb = b.fullName.split(" ")[0].toLowerCase()
      return fa.localeCompare(fb)
    })
  const ordered = [gitonga, ...rest].filter(Boolean)

  const now = new Date()
  const mm = String(now.getMonth() + 1).padStart(2, "0")
  const yy = String(now.getFullYear()).slice(2)

  const changes = []
  for (const [i, agent] of ordered.entries()) {
    const first3 = agent.fullName.split(" ")[0].substring(0, 3).toUpperCase()
    const code = `APL-${first3}-${String(i + 1).padStart(3, "0")}-${mm}/${yy}`
    if (agent.agentCode !== code) {
      changes.push({ id: agent.id, fullName: agent.fullName, old: agent.agentCode, new: code })
    }
  }

  console.log("RENUMBER_PLAN:", JSON.stringify(changes, null, 1))

  const sorted = [...changes].sort((a, b) => a.new.localeCompare(b.new))
  for (const c of sorted) {
    const clash = await prisma.aplAgent.count({ where: { agentCode: c.new } })
    if (clash > 0) {
      throw new Error(`target code ${c.new} still in use — aborting`)
    }
    const remapped = await prisma.user.updateMany({
      where: { referredByAgentCode: c.old },
      data: { referredByAgentCode: c.new },
    })
    await prisma.aplAgent.update({ where: { id: c.id }, data: { agentCode: c.new } })
    console.log("RENUMBERED:", JSON.stringify({ fullName: c.fullName, old: c.old, new: c.new, usersRemapped: remapped.count }, null, 1))
  }

  const final = await prisma.aplAgent.findMany({
    select: { fullName: true, agentCode: true },
    orderBy: { agentCode: "asc" },
  })
  console.log("FINAL_AGENTS:", JSON.stringify(final, null, 1))

  const orphanCodes = await prisma.user.findMany({
    where: { referredByAgentCode: { not: null } },
    select: { referredByAgentCode: true },
    distinct: ["referredByAgentCode"],
  })
  console.log("REFERRAL_CODES_STILL_USED:", JSON.stringify(orphanCodes.map((u) => u.referredByAgentCode)))
  console.log("RENUMBER_AGENTCODES_OK")
}

main()
  .catch((e) => {
    console.error("RENUMBER_AGENTCODES_FAIL:", e instanceof Error ? e.message : e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())