import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import { prisma } from "../../lib/prisma"
import { authenticate } from "../../middleware/auth"
import { signAccessToken, signRefreshToken } from "../../lib/jwt"

const router = Router()

function getAgentId(req: Request): { referralPartnerId: string; userId?: string } | null {
  if (req.user!.referralPartnerId) {
    return { referralPartnerId: req.user!.referralPartnerId, userId: req.user!.userId }
  }
  if (req.user!.userId) {
    return null
  }
  return null
}

async function resolveReferralPartnerId(req: Request): Promise<string | null> {
  if (req.user!.referralPartnerId) return req.user!.referralPartnerId
  if (req.user!.userId) {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { referralPartnerId: true, isAgent: true },
    })
    if (user?.isAgent && user.referralPartnerId) return user.referralPartnerId
  }
  return null
}

function requireAgent(fn: (req: Request, res: Response) => Promise<void>) {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      const referralPartnerId = await resolveReferralPartnerId(req)
      if (!referralPartnerId) {
        res.status(403).json({ error: "Agent access required" })
        return
      }
      ;(req as any).referralPartnerId = referralPartnerId
      await fn(req, res)
    } catch (error) {
      console.error("[AGENT]", "Error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  }
}

router.get("/dashboard", authenticate, requireAgent(async (req: Request, res: Response) => {
  const agentId = (req as any).referralPartnerId

  const [agent, totalReferrals, totalProperties, pendingCommissions, paidCommissions, totalEarnedAgg, pendingPayoutsAgg, totalPaidOutAgg, recentReferrals, recentCommissions, recentPayouts] = await Promise.all([
    prisma.referralPartner.findUnique({
      where: { id: agentId },
      select: { id: true, fullName: true, email: true, phone: true, partnerCode: true, commissionRate: true, commissionType: true, createdAt: true },
    }),
    prisma.user.count({ where: { referralPartnerId: agentId, deletedAt: null } }),
    prisma.property.count({ where: { agent: { referralPartnerId: agentId }, deletedAt: null } }),
    prisma.commission.count({ where: { referralPartnerId: agentId, status: "PENDING" } }),
    prisma.commission.count({ where: { referralPartnerId: agentId, status: "PAID" } }),
    prisma.commission.aggregate({ where: { referralPartnerId: agentId, status: "PAID" }, _sum: { amount: true } }),
    prisma.payout.count({ where: { referralPartnerId: agentId, status: "PENDING" } }),
    prisma.payout.aggregate({ where: { referralPartnerId: agentId, status: "PAID" }, _sum: { amount: true } }),
    prisma.user.findMany({
      where: { referralPartnerId: agentId, deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true, firstName: true, lastName: true, email: true, createdAt: true,
        properties: { select: { id: true, title: true, status: true }, take: 3 },
      },
    }),
    prisma.commission.findMany({
      where: { referralPartnerId: agentId },
      orderBy: { createdAt: "desc" },
      take: 5,
      include: {
        property: { select: { title: true } },
        user: { select: { firstName: true, lastName: true } },
      },
    }),
    prisma.payout.findMany({
      where: { referralPartnerId: agentId },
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
      partnerCode: agent.partnerCode,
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
}))

router.get("/commissions", authenticate, requireAgent(async (req: Request, res: Response) => {
  const agentId = (req as any).referralPartnerId
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))
  const status = (req.query.status as string) || ""
  const where: Record<string, unknown> = { referralPartnerId: agentId }
  if (status) where.status = status

  const [commissions, total] = await Promise.all([
    prisma.commission.findMany({
      where: where as any,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      include: {
        property: { select: { id: true, title: true, slug: true, price: true, currency: true } },
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    }),
    prisma.commission.count({ where: where as any }),
  ])

  res.json({ commissions, total, page, totalPages: Math.ceil(total / limit) })
}))

router.get("/payouts", authenticate, requireAgent(async (req: Request, res: Response) => {
  const agentId = (req as any).referralPartnerId
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))
  const status = (req.query.status as string) || ""
  const where: Record<string, unknown> = { referralPartnerId: agentId }
  if (status) where.status = status

  const [payouts, total] = await Promise.all([
    prisma.payout.findMany({
      where: where as any,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.payout.count({ where: where as any }),
  ])

  res.json({ payouts, total, page, totalPages: Math.ceil(total / limit) })
}))

router.get("/referrals", authenticate, requireAgent(async (req: Request, res: Response) => {
  const agentId = (req as any).referralPartnerId
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))
  const search = (req.query.search as string) || ""
  const where: Record<string, unknown> = { referralPartnerId: agentId, deletedAt: null }
  if (search) {
    where.OR = [
      { firstName: { contains: search, mode: "insensitive" } },
      { lastName: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
    ]
  }

  const [referrals, total] = await Promise.all([
    prisma.user.findMany({
      where: where as any,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true, firstName: true, lastName: true, email: true, phone: true,
        category: true, accountStatus: true, createdAt: true,
        _count: { select: { properties: true } },
      },
    }),
    prisma.user.count({ where: where as any }),
  ])

  res.json({ referrals, total, page, totalPages: Math.ceil(total / limit) })
}))

router.get("/referrals/:id", authenticate, requireAgent(async (req: Request, res: Response) => {
  const agentId = (req as any).referralPartnerId
  const referralId = String(req.params.id)

  const referral = await prisma.user.findFirst({
    where: { id: referralId, referralPartnerId: agentId, deletedAt: null },
    select: {
      id: true, firstName: true, lastName: true, email: true, phone: true,
      category: true, kycStatus: true, accountStatus: true, createdAt: true,
      properties: {
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        select: {
          id: true, title: true, slug: true, price: true, currency: true,
          propertyType: true, city: true, status: true, moderationStatus: true,
          images: true, createdAt: true,
        },
      },
    },
  })

  if (!referral) {
    res.status(404).json({ error: "Referral not found" })
    return
  }

  res.json({ referral })
}))

router.post("/disputes", authenticate, requireAgent(async (req: Request, res: Response) => {
  const agentId = (req as any).referralPartnerId
  const { commissionId, payoutId, title, description, amount } = req.body

  if (!title || !description) {
    res.status(400).json({ error: "title and description are required" })
    return
  }

  const dispute = await prisma.dispute.create({
    data: {
      referralPartnerId: agentId,
      commissionId: commissionId || null,
      payoutId: payoutId || null,
      title,
      description,
      amount: amount !== undefined ? amount : 0,
      currency: "KES",
      status: "PENDING",
    },
  })

  res.status(201).json({ dispute })
}))

router.get("/disputes", authenticate, requireAgent(async (req: Request, res: Response) => {
  const agentId = (req as any).referralPartnerId
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))
  const status = (req.query.status as string) || ""
  const where: Record<string, unknown> = { referralPartnerId: agentId }
  if (status) where.status = status

  const [disputes, total] = await Promise.all([
    prisma.dispute.findMany({
      where: where as any,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.dispute.count({ where: where as any }),
  ])

  res.json({ disputes, total, page, totalPages: Math.ceil(total / limit) })
}))

router.get("/disputes/:id", authenticate, requireAgent(async (req: Request, res: Response) => {
  const agentId = (req as any).referralPartnerId

  const dispute = await prisma.dispute.findFirst({
    where: { id: String(req.params.id), referralPartnerId: agentId },
  })

  if (!dispute) {
    res.status(404).json({ error: "Dispute not found" })
    return
  }

  res.json({ dispute })
}))

router.patch("/profile", authenticate, requireAgent(async (req: Request, res: Response) => {
  const agentId = (req as any).referralPartnerId
  const { fullName, phone } = req.body
  const data: Record<string, unknown> = {}
  if (fullName) data.fullName = fullName
  if (phone !== undefined) data.phone = phone

  if (Object.keys(data).length === 0) {
    res.status(400).json({ error: "No fields to update" })
    return
  }

  const agent = await prisma.referralPartner.update({
    where: { id: agentId },
    data,
    select: { id: true, fullName: true, email: true, phone: true, partnerCode: true },
  })

  res.json({ agent })
}))

router.post("/change-password", authenticate, requireAgent(async (req: Request, res: Response) => {
  const agentId = (req as any).referralPartnerId
  const { currentPassword, newPassword } = req.body

  if (!currentPassword || !newPassword) {
    res.status(400).json({ error: "currentPassword and newPassword are required" })
    return
  }

  if (newPassword.length < 8) {
    res.status(400).json({ error: "New password must be at least 8 characters" })
    return
  }

  const agent = await prisma.referralPartner.findUnique({ where: { id: agentId } })
  if (!agent || !agent.passwordHash) {
    res.status(400).json({ error: "Password change not available" })
    return
  }

  const valid = await bcrypt.compare(currentPassword, agent.passwordHash)
  if (!valid) {
    res.status(401).json({ error: "Current password is incorrect" })
    return
  }

  const passwordHash = await bcrypt.hash(newPassword, 12)
  await prisma.referralPartner.update({
    where: { id: agentId },
    data: { passwordHash, passwordChangedAt: new Date(), mustChangePassword: false },
  })

  res.json({ success: true })
}))

router.post("/first-password-change", authenticate, requireAgent(async (req: Request, res: Response) => {
  const agentId = (req as any).referralPartnerId
  const { newPassword } = req.body

  if (!newPassword) {
    res.status(400).json({ error: "newPassword is required" })
    return
  }

  if (newPassword.length < 8) {
    res.status(400).json({ error: "Password must be at least 8 characters" })
    return
  }

  const agent = await prisma.referralPartner.findUnique({ where: { id: agentId } })
  if (!agent) {
    res.status(404).json({ error: "Agent not found" })
    return
  }

  const passwordHash = await bcrypt.hash(newPassword, 12)
  await prisma.referralPartner.update({
    where: { id: agentId },
    data: { passwordHash, passwordChangedAt: new Date(), mustChangePassword: false },
  })

  res.json({ success: true })
}))

export default router