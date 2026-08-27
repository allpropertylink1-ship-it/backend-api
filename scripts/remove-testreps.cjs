// One-shot prod fix: remove test APL Representatives.
// Deletes any rep whose fullName/email marks it as test data
// (name contains "test", or email is @example.com / contains "test"),
// nulls users.referredByAgentCode for affected codes, and reports
// cascaded disputes/claims. Safe: users.aplAgentId is SetNull on delete.
const { PrismaClient } = require("@prisma/client")

const prisma = new PrismaClient()

function isTestRep(a) {
  const name = (a.fullName || "").toLowerCase()
  const email = (a.email || "").toLowerCase()
  return (
    name.includes("test") ||
    email.includes("test") ||
    email.endsWith("@example.com")
  )
}

async function main() {
  const agents = await prisma.aplAgent.findMany({
    orderBy: { fullName: "asc" },
    include: {
      _count: { select: { users: true, paymentClaims: true, disputes: true } },
    },
  })

  console.log("ALL_AGENTS:", JSON.stringify(
    agents.map((a) => ({
      id: a.id,
      fullName: a.fullName,
      email: a.email,
      agentCode: a.agentCode,
      status: a.status,
      users: a._count.users,
      claims: a._count.paymentClaims,
      disputes: a._count.disputes,
    })), null, 1))

  const testReps = agents.filter(isTestRep)

  if (testReps.length === 0) {
    console.log("NO_TEST_REPS_FOUND")
    console.log("REMOVE_TESTREPS_OK")
    return
  }

  for (const rep of testReps) {
    const refUsers = await prisma.user.count({
      where: { referredByAgentCode: rep.agentCode },
    })
    const codeNulled = await prisma.user.updateMany({
      where: { referredByAgentCode: rep.agentCode },
      data: { referredByAgentCode: null },
    })
    console.log("REMOVING:", JSON.stringify({
      id: rep.id,
      fullName: rep.fullName,
      email: rep.email,
      agentCode: rep.agentCode,
      status: rep.status,
      linkedUsers: rep._count.users,
      refCodeUsers: refUsers,
      refCodeNulled: codeNulled.count,
      claimsCascaded: rep._count.paymentClaims,
      disputesCascaded: rep._count.disputes,
    }, null, 1))
    await prisma.aplAgent.delete({ where: { id: rep.id } })
  }

  const remaining = await prisma.aplAgent.findMany({
    select: { fullName: true, agentCode: true, status: true },
  })
  console.log("REMAINING_AGENTS:", JSON.stringify(remaining, null, 1))

  const orphanCodes = await prisma.user.findMany({
    where: { referredByAgentCode: { not: null } },
    select: { referredByAgentCode: true },
    distinct: ["referredByAgentCode"],
  })
  console.log("REFERRAL_CODES_STILL_USED:", JSON.stringify(orphanCodes.map((u) => u.referredByAgentCode)))
  console.log("REMOVE_TESTREPS_OK")
}

main()
  .catch((e) => {
    console.error("REMOVE_TESTREPS_FAIL:", e instanceof Error ? e.message : e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
