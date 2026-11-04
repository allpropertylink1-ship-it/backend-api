import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { authenticate } from "../../middleware/auth"
import { invalidateCache } from "../../lib/cache-invalidate"
import { resolveAplAgentId } from "../../middleware/agent"

const VALID_CLAIM_TYPES = ["OWNER", "AGENT", "BNB", "SERVICE_PROVIDER", "FUNDI"] as const

const router = Router()

// POST /api/claims — APL Rep submits a commission claim for a referred user.
// Body: { referredUserId, claimType, propertyIds: string[], amount, agentNotes? }
// One claim per user rules:
//   1. Once any claim for the user is PAID (approved), no claim can ever be made against that user again (any rep).
//   2. A rep can only claim a user once (any status).
router.post("/", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const { referredUserId, claimType, propertyIds, amount, agentNotes } = req.body

  if (!referredUserId || typeof referredUserId !== "string") {
    res.status(400).json({ error: "referredUserId is required" }); return
  }
  if (!claimType || !VALID_CLAIM_TYPES.includes(claimType)) {
    res.status(400).json({ error: "claimType must be one of: OWNER, AGENT, BNB, SERVICE_PROVIDER, FUNDI" }); return
  }
  if (!Array.isArray(propertyIds) || propertyIds.length === 0 || propertyIds.some((p) => typeof p !== "string")) {
    res.status(400).json({ error: "propertyIds must be a non-empty array of listing IDs" }); return
  }
  if (new Set(propertyIds).size !== propertyIds.length) {
    res.status(400).json({ error: "Duplicate listings are not allowed" }); return
  }
  if (typeof amount !== "number" || !amount || amount <= 0) {
    res.status(400).json({ error: "Amount must be greater than 0" }); return
  }

  const agent = await prisma.aplAgent.findUnique({ where: { id: agentId } })
  if (!agent) { res.status(404).json({ error: "Agent not found" }); return }
  if (agent.status !== "ACTIVE") { res.status(403).json({ error: "Account is not active" }); return }

  // The referred user must exist and be linked to this rep.
  const referredUser = await prisma.user.findUnique({ where: { id: referredUserId } })
  if (!referredUser || referredUser.deletedAt) { res.status(404).json({ error: "Referred user not found" }); return }
  if (referredUser.aplAgentId !== agentId) { res.status(403).json({ error: "You can only claim users you referred" }); return }

  // RULE 1: Once approved (PAID), no claim can ever be made against this user again (any rep).
  const paidForUser = await prisma.paymentClaim.findFirst({
    where: { referredUserId, status: "PAID" },
    select: { id: true },
  })
  if (paidForUser) {
    res.status(400).json({ error: "This user already has an approved claim. No further claims can be made against them." }); return
  }

  // RULE 2: A rep can only claim a user once (any status).
  const alreadyClaimedByRep = await prisma.paymentClaim.findFirst({
    where: { referredUserId, aplAgentId: agentId },
    select: { id: true, status: true },
  })
  if (alreadyClaimedByRep) {
    res.status(400).json({ error: "You have already submitted a claim for this user." }); return
  }

  // Validate selected listings: exist, not deleted, belong to the referred user, approved/live.
  const properties = await prisma.property.findMany({
    where: {
      id: { in: propertyIds },
      deletedAt: null,
      agentId: referredUserId,
      moderationStatus: "APPROVED",
    },
    select: { id: true },
  })
  if (properties.length !== propertyIds.length) {
    res.status(400).json({ error: "One or more selected listings are invalid, not approved, or do not belong to this user." }); return
  }

  // Qualifying event: referred user must have a qualifying live listing/service.
  let qualified = false
  if (claimType === "OWNER" || claimType === "AGENT" || claimType === "BNB") {
    qualified = properties.length > 0
  } else {
    // Service providers / fundis: first active service unlocks commission.
    const service = await prisma.serviceListing.findFirst({
      where: { userId: referredUserId, deletedAt: null, status: "ACTIVE" },
      select: { id: true },
    })
    qualified = !!service
  }
  if (!qualified) {
    res.status(400).json({ error: "Referred user has no qualifying live listing/service yet" }); return
  }

  const rateSnapshot = Number(amount)

  const claim = await prisma.$transaction(async (tx) => {
    const c = await tx.paymentClaim.create({
      data: {
        aplAgentId: agentId,
        referredUserId,
        claimType,
        rateSnapshot,
        amount: rateSnapshot,
        currency: "KES",
        agentNotes: agentNotes || null,
        status: "PENDING",
      },
    })
    await tx.claimListing.createMany({
      data: propertyIds.map((pid) => ({ paymentClaimId: c.id, propertyId: pid })),
    })
    return c
  })

  await invalidateCache("claims:*")

  res.status(201).json({ claim })
})

router.get("/", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))
  const status = (req.query.status as string) || ""
  const claimType = (req.query.claimType as string) || ""

  const where: Record<string, unknown> = { aplAgentId: agentId }
  if (status) where.status = status
  if (claimType) where.claimType = claimType

  const [claims, total] = await Promise.all([
    prisma.paymentClaim.findMany({
      where: where as any,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      include: {
        referredUser: {
          select: { id: true, firstName: true, lastName: true, phone: true, email: true, userTypes: true, primaryUserType: true },
        },
        claimListings: {
          orderBy: { createdAt: "asc" },
          include: {
            property: {
              select: { id: true, title: true, slug: true, city: true, price: true, propertyType: true, moderationStatus: true },
            },
          },
        },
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
      referredUser: {
        select: { id: true, firstName: true, lastName: true, phone: true, email: true, userTypes: true, primaryUserType: true },
      },
      claimListings: {
        orderBy: { createdAt: "asc" },
        include: {
          property: {
            select: { id: true, title: true, slug: true, city: true, price: true, propertyType: true, moderationStatus: true },
          },
        },
      },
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
