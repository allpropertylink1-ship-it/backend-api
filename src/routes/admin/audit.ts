import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"

const router = Router()

router.get("/", requireAdmin, requirePermission("audit", "read"), async (req: Request, res: Response) => {
  try {
    const action = req.query.action as string
    const search = req.query.search as string
    const fromDate = req.query.from as string
    const toDate = req.query.to as string
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, parseInt(req.query.limit as string) || 50)

    const where: Record<string, unknown> = {}
    if (action && action !== "all") where.action = action
    if (search) where.OR = [{ entityType: { contains: search, mode: "insensitive" } }, { entityId: { contains: search, mode: "insensitive" } }]
    if (fromDate || toDate) { where.createdAt = {}; if (fromDate) (where.createdAt as Record<string, unknown>).gte = new Date(fromDate); if (toDate) (where.createdAt as Record<string, unknown>).lte = new Date(toDate + "T23:59:59.999Z") }

    const [total, logs] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit, include: { user: { select: { firstName: true, lastName: true, email: true } } } }),
    ])

    const uniqueActions = await prisma.auditLog.groupBy({ by: ["action"], _count: { action: true }, orderBy: { _count: { action: "desc" } } })

    res.json({ logs, pagination: { total, page, totalPages: Math.ceil(total / limit) }, actions: uniqueActions.map((a) => a.action) })
  } catch (error) {
    console.error("[ADMIN/AUDIT]", "Audit log error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
