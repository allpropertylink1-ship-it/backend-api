import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { authenticate } from "../../middleware/auth"

const router = Router()

router.get("/dashboard", authenticate, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.userId

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, aplAgentId: true, isAgent: true },
    })

    if (!user || !user.isAgent) {
      res.status(403).json({ error: "Agent access required" })
      return
    }

    let agentId = user.aplAgentId
    if (!agentId) {
      const agent = await prisma.aplAgent.findUnique({
        where: { email: user.email! },
        select: { id: true },
      })
      if (!agent) {
        res.status(403).json({ error: "Agent access required" })
        return
      }
      agentId = agent.id
      await prisma.user.update({
        where: { id: user.id },
        data: { aplAgentId: agentId },
      })
    }

    const [agent, totalReferrals, totalProperties, pendingCommissions, paidCommissions, totalEarnedAgg, pendingPayoutsAgg, totalPaidOutAgg, recentReferrals, recentCommissions, recentPayouts] = await Promise.all([
      prisma.aplAgent.findUnique({
        where: { id: agentId },
        select: { id: true, fullName: true, email: true, phone: true, agentCode: true, commissionRate: true, commissionType: true, createdAt: true },
      }),
      prisma.user.count({ where: { aplAgentId: agentId, deletedAt: null } }),
      prisma.property.count({ where: { agent: { aplAgentId: agentId }, deletedAt: null } }),
      prisma.commission.count({ where: { aplAgentId: agentId, status: "PENDING" } }),
      prisma.commission.count({ where: { aplAgentId: agentId, status: "PAID" } }),
      prisma.commission.aggregate({ where: { aplAgentId: agentId, status: "PAID" }, _sum: { amount: true } }),
      prisma.payout.count({ where: { aplAgentId: agentId, status: "PENDING" } }),
      prisma.payout.aggregate({ where: { aplAgentId: agentId, status: "PAID" }, _sum: { amount: true } }),
      prisma.user.findMany({
        where: { aplAgentId: agentId, deletedAt: null },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true, firstName: true, lastName: true, email: true, createdAt: true,
          properties: { select: { id: true, title: true, status: true }, take: 3 },
        },
      }),
      prisma.commission.findMany({
        where: { aplAgentId: agentId },
        orderBy: { createdAt: "desc" },
        take: 5,
        include: {
          property: { select: { title: true } },
          user: { select: { firstName: true, lastName: true } },
        },
      }),
      prisma.payout.findMany({
        where: { aplAgentId: agentId },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
    ])

    if (!agent) {
      res.status(404).json({ error: "Agent not found" })
      return
    }

    res.json({
      agent: {
        id: agent.id,
        fullName: agent.fullName,
        email: agent.email,
        phone: agent.phone,
        agentCode: agent.agentCode,
        commissionRate: Number(agent.commissionRate),
        commissionType: agent.commissionType,
        createdAt: agent.createdAt,
      },
      stats: {
        totalReferrals,
        totalProperties,
        pendingCommissions,
        paidCommissions,
        totalEarned: Number(totalEarnedAgg._sum.amount) || 0,
        pendingPayouts: pendingPayoutsAgg,
        totalPaidOut: Number(totalPaidOutAgg._sum.amount) || 0,
      },
      recentReferrals: recentReferrals.map((r) => ({
        id: r.id,
        firstName: r.firstName,
        lastName: r.lastName,
        email: r.email,
        createdAt: r.createdAt,
        properties: r.properties.map((p) => ({ id: p.id, title: p.title, status: p.status })),
      })),
      recentCommissions: recentCommissions.map((c) => ({
        id: c.id,
        amount: Number(c.amount),
        status: c.status,
        paidAt: c.paidAt,
        property: c.property,
        user: c.user,
      })),
      recentPayouts: recentPayouts.map((p) => ({
        id: p.id,
        amount: Number(p.amount),
        method: p.method,
        reference: p.reference,
        status: p.status,
        paidAt: p.paidAt,
      })),
    })
  } catch (error) {
    console.error("[AGENT/DASHBOARD]", "Dashboard error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
