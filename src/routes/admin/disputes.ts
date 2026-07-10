import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { authenticate, requireRole } from "../../middleware/auth"

const router = Router()

router.get("/stats", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const [total, pending, underReview, resolved, rejected] = await Promise.all([
      prisma.dispute.count(),
      prisma.dispute.count({ where: { status: "PENDING" } }),
      prisma.dispute.count({ where: { status: "UNDER_REVIEW" } }),
      prisma.dispute.count({ where: { status: "RESOLVED" } }),
      prisma.dispute.count({ where: { status: "REJECTED" } }),
    ])
    res.json({ total, pending, underReview, resolved, rejected })
  } catch (error) {
    console.error("[ADMIN/DISPUTES]", "Stats error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const status = (req.query.status as string) || ""
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))
    const where: Record<string, unknown> = {}
    if (status) where.status = status

    const [disputes, total] = await Promise.all([
      prisma.dispute.findMany({
        where: where as any,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
          commission: { select: { id: true, amount: true, status: true, property: { select: { title: true } } } },
          payout: { select: { id: true, amount: true, status: true } },
        },
      }),
      prisma.dispute.count({ where: where as any }),
    ])

    res.json({ disputes, total, page, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/DISPUTES]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const dispute = await prisma.dispute.findUnique({
      where: { id: String(req.params.id) },
      include: {
        aplAgent: { select: { id: true, fullName: true, email: true, phone: true, agentCode: true } },
        commission: {
          select: {
            id: true, amount: true, status: true, paidAt: true, createdAt: true,
            property: { select: { id: true, title: true, slug: true, price: true } },
            user: { select: { id: true, firstName: true, lastName: true, email: true } },
          },
        },
        payout: { select: { id: true, amount: true, status: true, method: true, reference: true, paidAt: true, createdAt: true } },
      },
    })
    if (!dispute) { res.status(404).json({ error: "Dispute not found" }); return }
    res.json({ dispute })
  } catch (error) {
    console.error("[ADMIN/DISPUTES]", "Get error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const { status, resolution } = req.body
    if (!status) {
      res.status(400).json({ error: "status is required" })
      return
    }

    const data: Record<string, unknown> = { status }
    if (resolution !== undefined) data.resolution = resolution
    if (status === "RESOLVED" || status === "REJECTED") {
      data.resolvedBy = req.user!.userId
      data.resolvedAt = new Date()
    }

    const dispute = await prisma.dispute.update({
      where: { id: String(req.params.id) },
      data,
      include: {
        aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
      },
    })

    res.json({ dispute })
  } catch (error) {
    console.error("[ADMIN/DISPUTES]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router