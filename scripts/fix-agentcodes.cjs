// One-shot prod fix: re-code all APL Agents to APL-{first3}-{seq}-08/26,
// ordered Gitonga Wathanga first, then alphabetical by first name.
// Sets createdAt to 2026-08-01 and remaps users.referredByAgentCode old->new.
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
  const createdDate = new Date("2026-08-01T00:00:00.000Z")

  const changes = []
  for (const [i, agent] of ordered.entries()) {
    const first3 = agent.fullName.split(" ")[0].substring(0, 3).toUpperCase()
    const code = `APL-${first3}-${String(i + 1).padStart(3, "0")}-${mm}/${yy}`
    const oldCode = agent.agentCode
    if (oldCode !== code || agent.createdAt.toISOString().slice(0, 10) !== "2026-08-01") {
      if (oldCode !== code) {
        const remapped = await prisma.user.updateMany({
          where: { referredByAgentCode: oldCode },
          data: { referredByAgentCode: code },
        })
        changes.push({ fullName: agent.fullName, old: oldCode, new: code, usersRemapped: remapped.count })
      }
      await prisma.aplAgent.update({ where: { id: agent.id }, data: { agentCode: code, createdAt: createdDate } })
    }
  }

  console.log("AGENT_CODES:", JSON.stringify(changes, null, 1))

  const orphanCodes = await prisma.user.findMany({
    where: { referredByAgentCode: { not: null } },
    select: { referredByAgentCode: true },
    distinct: ["referredByAgentCode"],
  })
  console.log("REMAINING_REFERRAL_CODES:", JSON.stringify(orphanCodes.map((u) => u.referredByAgentCode)))

  const final = await prisma.aplAgent.findMany({ select: { fullName: true, agentCode: true, createdAt: true } })
  console.log("FINAL_AGENTS:", JSON.stringify(final.map((a) => ({ fullName: a.fullName, code: a.agentCode, createdAt: a.createdAt.toISOString().slice(0, 10) })), null, 1))
  console.log("FIX_AGENTCODES_OK")
}

main()
  .catch((e) => {
    console.error("FIX_AGENTCODES_FAIL:", e instanceof Error ? e.message : e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())