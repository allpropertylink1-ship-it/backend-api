import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { authenticate } from "../../middleware/auth"
import { invalidateCache } from "../../lib/cache-invalidate"
import { resolveAplAgentId } from "../../middleware/agent"

const router = Router()

router.post("/", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const { propertyId, unitId, amount, currency, agentNotes } = req.body

  if (amount === undefined || amount <= 0) {
    res.status(400).json({ error: "Amount must be greater than 0" }); return
  }

  const agent = await prisma.aplAgent.findUnique({ where: { id: agentId } })
  if (!agent) { res.status(404).json({ error: "Agent not found" }); return }
  if (agent.status !== "ACTIVE") { res.status(403).json({ error: "Account is not active" }); return }

  if (propertyId) {
    const property = await prisma.property.findUnique({ where: { id: propertyId } })
    if (!property || property.deletedAt) { res.status(404).json({ error: "Property not found" }); return }
    if (property.moderationStatus !== "APPROVED") { res.status(400).json({ error: "Only approved listings can be claimed" }); return }
    // The listing must belong to one of this rep's referred users.
    const owner = property.agentId
      ? await prisma.user.findFirst({ where: { id: property.agentId, aplAgentId: agentId, deletedAt: null }, select: { id: true } })
      : null
    if (!owner) { res.status(403).json({ error: "You can only claim listings from users you referred" }); return }
    if (unitId) {
      // Unit-level claim: the unit must belong to this building and be unclaimed.
      // Parent isClaimed stays for whole-building sales only — unit claims
      // never flip it, so other configurations remain claimable.
      const unit = await (prisma as any).propertyUnit.findFirst({ where: { id: unitId, propertyId } })
      if (!unit) { res.status(404).json({ error: "Unit not found on this listing" }); return }
    } else if (property.isClaimed) {
      res.status(400).json({ error: "This listing has already been claimed" }); return
    }
  }

  const claim = await prisma.paymentClaim.create({
    data: {
      aplAgentId: agentId,
      propertyId: propertyId || null,
      unitId: unitId || null,
      amount,
      currency: currency || "KES",
      agentNotes: agentNotes || null,
      status: "PENDING",
    },
  })

  await invalidateCache("claims:*")

  res.status(201).json({ claim })
})

router.get("/available-listings", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!

  const referredUsers = await prisma.user.findMany({
    where: { aplAgentId: agentId, deletedAt: null },
    select: { id: true },
  })
  const userIds = referredUsers.map((u) => u.id)

  if (userIds.length === 0) { res.json({ listings: [] }); return }

  const listings = await prisma.property.findMany({
    where: {
      agentId: { in: userIds },
      deletedAt: null,
      isClaimed: false,
      moderationStatus: "APPROVED",
    },
    select: {
      id: true, title: true, slug: true, price: true, currency: true,
      city: true, propertyType: true, createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  })

  res.json({ listings })
})

router.get("/", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))
  const status = (req.query.status as string) || ""

  const where: Record<string, unknown> = { aplAgentId: agentId }
  if (status) where.status = status

  const [claims, total] = await Promise.all([
    prisma.paymentClaim.findMany({
      where: where as any,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      include: {
        property: { select: { id: true, title: true, slug: true, city: true, price: true } },
        unit: { select: { id: true, configuration: true, label: true, price: true } },
      },
    }),
    prisma.paymentClaim.count({ where: where as any }),
  ])

  res.json({ claims, total, page, totalPages: Math.ceil(total / limit) })
})

router.get("/:id", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!

  const claim = await prisma.paymentClaim.findFirst({
    where: { id: String(req.params.id), aplAgentId: agentId },
    include: {
      property: { select: { id: true, title: true, slug: true, city: true, price: true } },
      unit: { select: { id: true, configuration: true, label: true, price: true } },
    },
  })

  if (!claim) { res.status(404).json({ error: "Claim not found" }); return }

  res.json({ claim })
})

router.patch("/:id/accept-modified", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!

  const claim = await prisma.paymentClaim.findFirst({
    where: { id: String(req.params.id), aplAgentId: agentId },
  })

  if (!claim) { res.status(404).json({ error: "Claim not found" }); return }
  if (claim.status !== "AWAITING_AGENT_ACCEPTANCE") {
    res.status(400).json({ error: "Claim is not awaiting your acceptance" }); return
  }
  if (!claim.adminModifiedAmount) {
    res.status(400).json({ error: "No modified amount found" }); return
  }

  await prisma.paymentClaim.update({
    where: { id: claim.id },
    data: { status: "PAID", paidAt: new Date(), amount: claim.adminModifiedAmount },
  })

  if (claim.propertyId && !claim.unitId) {
    await prisma.property.update({ where: { id: claim.propertyId }, data: { isClaimed: true, claimedAt: new Date() } })
  }

  await invalidateCache("claims:*")

  res.json({ success: true })
})

router.patch("/:id/reject-modified", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!

  const claim = await prisma.paymentClaim.findFirst({
    where: { id: String(req.params.id), aplAgentId: agentId },
  })

  if (!claim) { res.status(404).json({ error: "Claim not found" }); return }
  if (claim.status !== "AWAITING_AGENT_ACCEPTANCE") {
    res.status(400).json({ error: "Claim is not awaiting your acceptance" }); return
  }

  await prisma.paymentClaim.update({
    where: { id: claim.id },
    data: { status: "REJECTED" },
  })

  await invalidateCache("claims:*")

  res.json({ success: true })
})

export default router
