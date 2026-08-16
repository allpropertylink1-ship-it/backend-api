import { Router, Request, Response } from "express"
import bcrypt from "bcryptjs"
import { prisma } from "../../lib/prisma"
import { authenticate } from "../../middleware/auth"
import { resolveAplAgentId } from "../../middleware/agent"

const router = Router()

router.get("/dashboard", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!

  const [agent, totalReferrals, totalProperties, recentReferrals, recentClaims, claimsStats] = await Promise.all([
    prisma.aplAgent.findUnique({
      where: { id: agentId },
      select: { id: true, fullName: true, email: true, phone: true, agentCode: true, createdAt: true },
    }),
    prisma.user.count({ where: { aplAgentId: agentId, deletedAt: null } }),
    prisma.property.count({ where: { agent: { aplAgentId: agentId }, deletedAt: null } }),
    prisma.user.findMany({
      where: { aplAgentId: agentId, deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true, firstName: true, lastName: true, email: true, createdAt: true,
        properties: { select: { id: true, title: true, status: true }, take: 3 },
      },
    }),
    prisma.paymentClaim.findMany({
      where: { aplAgentId: agentId },
      orderBy: { createdAt: "desc" },
      take: 5,
      include: {
        property: { select: { title: true } },
      },
    }),
    prisma.paymentClaim.groupBy({
      by: ["status"],
      where: { aplAgentId: agentId },
      _count: true,
      _sum: { amount: true },
    }),
  ])

  if (!agent) {
    res.status(404).json({ error: "Agent not found" })
    return
  }

  const pendingClaims = claimsStats.find(c => c.status === "PENDING")?._count || 0
  const paidClaims = claimsStats.find(c => c.status === "PAID")?._count || 0
  const totalPaid = claimsStats.find(c => c.status === "PAID")?._sum.amount || 0

  res.json({
    agent: {
      id: agent.id,
      fullName: agent.fullName,
      email: agent.email,
      phone: agent.phone,
      agentCode: agent.agentCode,
      createdAt: agent.createdAt,
    },
    stats: {
      totalReferrals,
      totalProperties,
      pendingClaims,
      paidClaims,
      totalPaid: Number(totalPaid) || 0,
    },
    recentReferrals: recentReferrals.map((r) => ({
      id: r.id,
      firstName: r.firstName,
      lastName: r.lastName,
      email: r.email,
      createdAt: r.createdAt,
       properties: r.properties.map((p) => ({ id: p.id, title: p.title, status: p.status })),
     })),
     recentClaims: recentClaims.map((c) => ({
      id: c.id,
      amount: Number(c.amount),
      status: c.status,
      paidAt: c.paidAt,
      property: c.property,
      adminModifiedAmount: c.adminModifiedAmount ? Number(c.adminModifiedAmount) : null,
    })),
  })
})

router.get("/referrals", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))
  const search = (req.query.search as string) || ""
  const status = (req.query.status as string) || "ACTIVE"
  const where: Record<string, unknown> = { aplAgentId: agentId }
  if (status === "DELETED") {
    where.deletedAt = { not: null }
  } else {
    where.deletedAt = null
  }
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
      orderBy: status === "DELETED" ? { deletedAt: "desc" } : { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true, firstName: true, lastName: true, email: true, phone: true,
        category: true, accountStatus: true, createdAt: true, deletedAt: true,
        _count: { select: { properties: true } },
      },
    }),
    prisma.user.count({ where: where as any }),
  ])

  res.json({ referrals, total, page, totalPages: Math.ceil(total / limit) })
})

router.get("/referrals/:id", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const referralId = String(req.params.id)

  const referral = await prisma.user.findFirst({
    where: { id: referralId, aplAgentId: agentId },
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
})

router.get("/referrals/:id/properties/:propertyId", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const referralId = String(req.params.id)
  const propertyId = String(req.params.propertyId)

  const referral = await prisma.user.findFirst({
    where: { id: referralId, aplAgentId: agentId },
    select: { id: true },
  })
  if (!referral) {
    res.status(404).json({ error: "Referral not found" })
    return
  }

  const property = await prisma.property.findFirst({
    where: { id: propertyId, agentId: referral.id, deletedAt: null },
    select: {
      id: true, title: true, slug: true, description: true, price: true, currency: true,
      propertyType: true, listingPurpose: true, subType: true, address: true, city: true,
      region: true, bedrooms: true, bathrooms: true, area: true, features: true, images: true,
      latitude: true, longitude: true, moderationStatus: true,
    },
  })
  if (!property) {
    res.status(404).json({ error: "Property not found" })
    return
  }

  res.json({ property })
})

router.post("/disputes", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const { claimId, title, description, amount } = req.body

  if (!title || !description) {
    res.status(400).json({ error: "title and description are required" })
    return
  }

  const dispute = await prisma.dispute.create({
    data: {
      aplAgentId: agentId,
      claimId: claimId || null,
      title,
      description,
      amount: amount !== undefined ? amount : 0,
      currency: "KES",
      status: "PENDING",
    },
  })

  res.status(201).json({ dispute })
})

router.get("/disputes", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))
  const status = (req.query.status as string) || ""
  const where: Record<string, unknown> = { aplAgentId: agentId }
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
})

router.get("/disputes/:id", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!

  const dispute = await prisma.dispute.findFirst({
    where: { id: String(req.params.id), aplAgentId: agentId },
  })

  if (!dispute) {
    res.status(404).json({ error: "Dispute not found" })
    return
  }

  res.json({ dispute })
})

router.patch("/profile", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const { fullName, phone } = req.body
  const data: Record<string, unknown> = {}
  if (fullName) data.fullName = fullName
  if (phone !== undefined) data.phone = phone

  if (Object.keys(data).length === 0) {
    res.status(400).json({ error: "No fields to update" })
    return
  }

  const agent = await prisma.aplAgent.update({
    where: { id: agentId },
    data,
    select: { id: true, fullName: true, email: true, phone: true, agentCode: true },
  })

  res.json({ agent })
})

router.post("/change-password", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const { currentPassword, newPassword } = req.body

  if (!currentPassword || !newPassword) {
    res.status(400).json({ error: "currentPassword and newPassword are required" })
    return
  }

  if (newPassword.length < 8) {
    res.status(400).json({ error: "New password must be at least 8 characters" })
    return
  }

  const agent = await prisma.aplAgent.findUnique({ where: { id: agentId } })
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
  await prisma.aplAgent.update({
    where: { id: agentId },
    data: { passwordHash, passwordChangedAt: new Date(), mustChangePassword: false },
  })

  res.json({ success: true })
})

router.post("/first-password-change", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const { newPassword } = req.body

  if (!newPassword) {
    res.status(400).json({ error: "newPassword is required" })
    return
  }

  if (newPassword.length < 8) {
    res.status(400).json({ error: "Password must be at least 8 characters" })
    return
  }

  const agent = await prisma.aplAgent.findUnique({ where: { id: agentId } })
  if (!agent) {
    res.status(404).json({ error: "Agent not found" })
    return
  }

  const passwordHash = await bcrypt.hash(newPassword, 12)
  await prisma.aplAgent.update({
    where: { id: agentId },
    data: { passwordHash, passwordChangedAt: new Date(), mustChangePassword: false },
  })

  res.json({ success: true })
})

export default router