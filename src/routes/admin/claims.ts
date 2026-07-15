import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"

const router = Router()

router.get("/", requireAdmin, async (req: Request, res: Response) => {
  try {
    const search = (req.query.search as string) || ""
    const status = (req.query.status as string) || ""
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))

    const where: Record<string, unknown> = {}
    if (status) where.status = status
    if (search) {
      where.referralPartner = { fullName: { contains: search, mode: "insensitive" } }
    }

    const [claims, total] = await Promise.all([
      prisma.paymentClaim.findMany({
        where: where as any,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          referralPartner: { select: { id: true, fullName: true, email: true, partnerCode: true } },
        },
      }),
      prisma.paymentClaim.count({ where: where as any }),
    ])

    res.json({ claims, total, page, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/CLAIMS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/stats", requireAdmin, async (req: Request, res: Response) => {
  try {
    const [total, pending, approved, rejected] = await Promise.all([
      prisma.paymentClaim.count(),
      prisma.paymentClaim.count({ where: { status: "PENDING" } }),
      prisma.paymentClaim.count({ where: { status: "APPROVED" } }),
      prisma.paymentClaim.count({ where: { status: "REJECTED" } }),
    ])
    res.json({ total, pending, approved, rejected })
  } catch (error) {
    console.error("[ADMIN/CLAIMS]", "Stats error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const claim = await prisma.paymentClaim.findUnique({
      where: { id: String(req.params.id) },
      include: {
        referralPartner: { select: { id: true, fullName: true, email: true, partnerCode: true, phone: true } },
      },
    })
    if (!claim) { res.status(404).json({ error: "Claim not found" }); return }
    res.json({ claim })
  } catch (error) {
    console.error("[ADMIN/CLAIMS]", "Get error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { status, adminNotes } = req.body
    if (!status || !["APPROVED", "REJECTED"].includes(status)) {
      res.status(400).json({ error: "Status must be APPROVED or REJECTED" }); return
    }

    const existing = await prisma.paymentClaim.findUnique({ where: { id: String(req.params.id) } })
    if (!existing) { res.status(404).json({ error: "Claim not found" }); return }
    if (existing.status !== "PENDING") {
      res.status(400).json({ error: "Only pending claims can be reviewed" }); return
    }

    const claim = await prisma.paymentClaim.update({
      where: { id: String(req.params.id) },
      data: {
        status,
        adminNotes: adminNotes || null,
        reviewedById: req.adminId,
        reviewedAt: new Date(),
      },
      include: {
        referralPartner: { select: { id: true, fullName: true, email: true, partnerCode: true } },
      },
    })

    res.json({ claim })
  } catch (error) {
    console.error("[ADMIN/CLAIMS]", "Review error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
