import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"

const router = Router()

router.get("/", requireAdmin, requirePermission("claims", "read"), async (req: Request, res: Response) => {
  try {
    const search = (req.query.search as string) || ""
    const status = (req.query.status as string) || ""
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))

    const where: Record<string, unknown> = {}
    if (status) where.status = status
    if (search) {
      where.aplAgent = { fullName: { contains: search, mode: "insensitive" } }
    }

    const [claims, total] = await Promise.all([
      prisma.paymentClaim.findMany({
        where: where as any,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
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

router.get("/stats", requireAdmin, requirePermission("claims", "read"), async (req: Request, res: Response) => {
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

router.get("/:id", requireAdmin, requirePermission("claims", "read"), async (req: Request, res: Response) => {
  try {
    const claim = await prisma.paymentClaim.findUnique({
      where: { id: String(req.params.id) },
      include: {
        aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true, phone: true } },
      },
    })
    if (!claim) { res.status(404).json({ error: "Claim not found" }); return }
    res.json({ claim })
  } catch (error) {
    console.error("[ADMIN/CLAIMS]", "Get error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, requirePermission("claims", "write"), async (req: Request, res: Response) => {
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
        aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
      },
    })

    res.json({ claim })
  } catch (error) {
    console.error("[ADMIN/CLAIMS]", "Review error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/bulk", requireAdmin, requirePermission("claims", "write"), async (req: Request, res: Response) => {
  try {
    const { ids, action, adminNotes } = req.body as { ids?: string[]; action?: string; adminNotes?: string }
    if (!ids?.length || !action) { res.status(400).json({ error: "ids and action are required" }); return }

    switch (action) {
      case "approve":
        await prisma.paymentClaim.updateMany({ where: { id: { in: ids }, status: "PENDING" }, data: { status: "APPROVED", reviewedAt: new Date(), adminNotes: adminNotes || null } })
        break
      case "reject":
        await prisma.paymentClaim.updateMany({ where: { id: { in: ids }, status: "PENDING" }, data: { status: "REJECTED", reviewedAt: new Date(), adminNotes: adminNotes || null } })
        break
      default:
        res.status(400).json({ error: `Unknown action: ${action}` }); return
    }

    res.json({ success: true, affected: ids.length })
  } catch (error) {
    console.error("[ADMIN/CLAIMS]", "Bulk action error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
