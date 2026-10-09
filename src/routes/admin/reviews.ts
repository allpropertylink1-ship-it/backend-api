import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { auditLogStore } from "../../lib/audit"

const router = Router()

router.get("/stats", requireAdmin, requirePermission("reviews", "read"), async (_req: Request, res: Response) => {
  try {
    const [total, last30] = await Promise.all([
      prisma.review.count(),
      prisma.review.count({ where: { createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } } }),
    ])
    const agg = await prisma.review.aggregate({ _avg: { rating: true } })
    res.json({ total, last30, avgRating: agg._avg.rating ? Number(agg._avg.rating.toFixed(1)) : null })
  } catch (error) {
    console.error("[ADMIN/REVIEWS]", "Stats error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/", requireAdmin, requirePermission("reviews", "read"), async (req: Request, res: Response) => {
  try {
    const search = (req.query.search as string) || ""
    const targetType = (req.query.targetType as string) || ""
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))

    const where: Record<string, unknown> = {}
    if (targetType) where.targetType = targetType
    if (search) {
      where.OR = [
        { comment: { contains: search, mode: "insensitive" } },
        { targetId: { equals: search } },
      ]
    }

    const [reviews, total] = await Promise.all([
      prisma.review.findMany({
        where: where as any,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          targetType: true,
          targetId: true,
          rating: true,
          comment: true,
          createdAt: true,
          updatedAt: true,
          user: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
      }),
      prisma.review.count({ where: where as any }),
    ])

    res.json({ reviews, total, page, limit, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/REVIEWS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", requireAdmin, requirePermission("reviews", "write"), async (req: Request, res: Response) => {
  try {
    const existing = await prisma.review.findUnique({ where: { id: String(req.params.id) } })
    await prisma.review.delete({ where: { id: String(req.params.id) } })
    try {
      await auditLogStore.create({
        action: "DELETE_REVIEW",
        entityType: "REVIEW",
        entityId: String(req.params.id),
        oldData: existing ? { targetType: existing.targetType, targetId: existing.targetId, rating: existing.rating } : undefined,
        newData: { adminEmail: req.adminEmail },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/REVIEWS]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
