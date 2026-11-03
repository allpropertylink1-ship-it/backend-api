import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { authenticate } from "../../middleware/auth"
import { invalidateCache } from "../../lib/cache-invalidate"
import { resolveAplAgentId } from "../../middleware/agent"

const VALID_CLAIM_TYPES = ["OWNER", "AGENT", "BNB", "SERVICE_PROVIDER", "FUNDI"] as const

const router = Router()

router.post("/", authenticate, resolveAplAgentId, async (req: Request, res: Response) => {
  const agentId = req.user!.aplAgentId!
  const { referredUserId, claimType, amount, agentNotes } = req.body

  if (!referredUserId || typeof referredUserId !== "string") {
    res.status(400).json({ error: "referredUserId is required" }); return
  }
  if (!claimType || !VALID_CLAIM_TYPES.includes(claimType)) {
    res.status(400).json({ error: "claimType must be one of: OWNER, AGENT, BNB, SERVICE_PROVIDER, FUNDI" }); return
  }

  const agent = await prisma.aplAgent.findUnique({ where: { id: agentId } })
  if (!agent) { res.status(404).json({ error: "Agent not found" }); return }
  if (agent.status !== "ACTIVE") { res.status(403).json({ error: "Account is not active" }); return }

  // The referred user must exist and be linked to this rep.
  const referredUser = await prisma.user.findUnique({ where: { id: referredUserId } })
  if (!referredUser || referredUser.deletedAt) { res.status(404).json({ error: "Referred user not found" }); return }
  if (referredUser.aplAgentId !== agentId) { res.status(403).json({ error: "You can only claim users you referred" }); return }

  // One commission per referred person, ever.
  const existingPaid = await prisma.paymentClaim.findFirst({
    where: { referredUserId, status: "PAID" },
    select: { id: true },
  })
  if (existingPaid) { res.status(400).json({ error: "This referred user already has a paid commission" }); return }

  // Qualifying event: first listing/service must be live.
  let qualified = false
  if (claimType === "OWNER" || claimType === "AGENT" || claimType === "BNB") {
    const listing = await prisma.property.findFirst({
      where: {
        agentId: referredUserId,
        deletedAt: null,
        moderationStatus: "APPROVED",
      },
      select: { id: true },
    })
    qualified = !!listing
  } else {
    // Service providers / fundis: services go live immediately — first service created unlocks commission.
    const service = await prisma.serviceListing.findFirst({
      where: { userId: referredUserId, deletedAt: null, status: "ACTIVE" },
      select: { id: true },
    })
    qualified = !!service
  }
  if (!qualified) {
    res.status(400).json({ error: "Referred user has no qualifying live listing/service yet" }); return
  }

  // Resolve the rate card amount (default suggestion) — rep may override.
  const rateCard = await prisma.commissionRate.findUnique({
    where: { claimType },
    select: { amount: true, active: true },
  })
  let rateSnapshot: number
  if (amount === undefined || amount === null) {
    if (!rateCard || !rateCard.active) {
      res.status(400).json({ error: "Commission rate not configured for this claim type" }); return
    }
    rateSnapshot = Number(rateCard.amount)
  } else {
    if (amount <= 0) { res.status(400).json({ error: "Amount must be greater than 0" }); return }
    rateSnapshot = rateCard ? Number(rateCard.amount) : Number(amount)
  }

  const claim = await prisma.paymentClaim.create({
    data: {
      aplAgentId: agentId,
      referredUserId,
      claimType,
      rateSnapshot,
      amount,
      currency: "KES",
      agentNotes: agentNotes || null,
      status: "PENDING",
    },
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
