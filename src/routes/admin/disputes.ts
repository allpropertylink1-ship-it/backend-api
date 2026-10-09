import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { auditLogStore } from "../../lib/audit"

const router = Router()

router.get("/stats", requireAdmin, requirePermission("disputes", "read"), async (req: Request, res: Response) => {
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

router.get("/", requireAdmin, requirePermission("disputes", "read"), async (req: Request, res: Response) => {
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
          claim: { select: { id: true, amount: true, status: true, property: { select: { title: true } }, unit: { select: { id: true, configuration: true, label: true } } } },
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

router.get("/:id", requireAdmin, requirePermission("disputes", "read"), async (req: Request, res: Response) => {
  try {
    const dispute = await prisma.dispute.findUnique({
      where: { id: String(req.params.id) },
      include: {
        aplAgent: { select: { id: true, fullName: true, email: true, phone: true, agentCode: true } },
        claim: {
          select: {
            id: true, amount: true, status: true, paidAt: true, createdAt: true,
            property: { select: { id: true, title: true, slug: true, price: true } },
            unit: { select: { id: true, configuration: true, label: true } },
          },
        },
      },
    })
    if (!dispute) { res.status(404).json({ error: "Dispute not found" }); return }
    res.json({ dispute })
  } catch (error) {
    console.error("[ADMIN/DISPUTES]", "Get error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, requirePermission("disputes", "write"), async (req: Request, res: Response) => {
  try {
    const { status, resolution } = req.body
    if (!status) {
      res.status(400).json({ error: "status is required" })
      return
    }

    const data: Record<string, unknown> = { status }
    if (resolution !== undefined) data.resolution = resolution
    if (status === "RESOLVED" || status === "REJECTED") {
      data.resolvedBy = req.adminId
      data.resolvedAt = new Date()
    }

    const previous = await prisma.dispute.findUnique({ where: { id: String(req.params.id) }, select: { status: true } })
    const dispute = await prisma.dispute.update({
      where: { id: String(req.params.id) },
      data,
      include: {
        aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
      },
    })

    try {
      await auditLogStore.create({
        action: "UPDATE_DISPUTE",
        entityType: "DISPUTE",
        entityId: dispute.id,
        oldData: previous ? { status: previous.status } : undefined,
        newData: { status: dispute.status, resolution: resolution ?? null, adminEmail: req.adminEmail },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }

    res.json({ dispute })
  } catch (error) {
    console.error("[ADMIN/DISPUTES]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/bulk", requireAdmin, requirePermission("disputes", "write"), async (req: Request, res: Response) => {
  try {
    const { ids, action, resolution } = req.body as { ids?: string[]; action?: string; resolution?: string }
    if (!ids?.length || !action) { res.status(400).json({ error: "ids and action are required" }); return }

    switch (action) {
      case "under-review":
        await prisma.dispute.updateMany({ where: { id: { in: ids }, status: "PENDING" }, data: { status: "UNDER_REVIEW" } })
        break
      case "resolve":
        await prisma.dispute.updateMany({ where: { id: { in: ids }, status: { not: "RESOLVED" } }, data: { status: "RESOLVED", resolution: resolution || "Resolved by admin.", resolvedAt: new Date() } })
        break
      case "reject":
        await prisma.dispute.updateMany({ where: { id: { in: ids }, status: { not: "RESOLVED" } }, data: { status: "REJECTED", resolution: resolution || "Rejected by admin.", resolvedAt: new Date() } })
        break
      default:
        res.status(400).json({ error: `Unknown action: ${action}` }); return
    }

    try {
      await auditLogStore.create({
        action: "BULK_DISPUTE_ACTION",
        entityType: "DISPUTE",
        entityId: ids.join(","),
        newData: { action, count: ids.length, resolution: resolution || null, adminEmail: req.adminEmail },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }

    res.json({ success: true, affected: ids.length })
  } catch (error) {
    console.error("[ADMIN/DISPUTES]", "Bulk action error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router