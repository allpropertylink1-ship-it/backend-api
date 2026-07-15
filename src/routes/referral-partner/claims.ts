import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { authenticate } from "../../middleware/auth"

const router = Router()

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
      console.error("[AGENT/CLAIMS]", "Error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  }
}

router.post("/", authenticate, requireAgent(async (req: Request, res: Response) => {
  const agentId = (req as any).referralPartnerId
  const { amount, currency, periodLabel, notes } = req.body

  if (amount === undefined || amount <= 0) {
    res.status(400).json({ error: "Amount must be greater than 0" }); return
  }

  const agent = await prisma.referralPartner.findUnique({ where: { id: agentId } })
  if (!agent) { res.status(404).json({ error: "Agent not found" }); return }
  if (agent.status !== "ACTIVE") { res.status(403).json({ error: "Account is not active" }); return }

  const claim = await prisma.paymentClaim.create({
    data: {
      referralPartnerId: agentId,
      amount,
      currency: currency || "KES",
      periodLabel: periodLabel || null,
      notes: notes || null,
      status: "PENDING",
    },
  })

  res.status(201).json({ claim })
}))

router.get("/", authenticate, requireAgent(async (req: Request, res: Response) => {
  const agentId = (req as any).referralPartnerId
  const page = Math.max(1, parseInt(req.query.page as string) || 1)
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))
  const status = (req.query.status as string) || ""

  const where: Record<string, unknown> = { referralPartnerId: agentId }
  if (status) where.status = status

  const [claims, total] = await Promise.all([
    prisma.paymentClaim.findMany({
      where: where as any,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.paymentClaim.count({ where: where as any }),
  ])

  res.json({ claims, total, page, totalPages: Math.ceil(total / limit) })
}))

router.get("/:id", authenticate, requireAgent(async (req: Request, res: Response) => {
  const agentId = (req as any).referralPartnerId

  const claim = await prisma.paymentClaim.findFirst({
    where: { id: String(req.params.id), referralPartnerId: agentId },
  })

  if (!claim) { res.status(404).json({ error: "Claim not found" }); return }

  res.json({ claim })
}))

export default router
