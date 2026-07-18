import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"

const router = Router()

router.get("/", requireAdmin, requirePermission("commissions", "read"), async (req: Request, res: Response) => {
  try {
    const search = (req.query.search as string) || ""
    const status = (req.query.status as string) || ""
    const agentId = (req.query.agentId as string) || ""
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))

    const where: Record<string, unknown> = {}
    if (status) where.status = status
    if (agentId) where.aplAgentId = agentId
    if (search) {
      where.OR = [
        { aplAgent: { fullName: { contains: search, mode: "insensitive" } } },
        { property: { title: { contains: search, mode: "insensitive" } } },
        { user: { firstName: { contains: search, mode: "insensitive" } } },
        { user: { lastName: { contains: search, mode: "insensitive" } } },
      ]
    }

    const [commissions, total] = await Promise.all([
      prisma.commission.findMany({
        where: where as any,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          aplAgent: { select: { id: true, fullName: true, agentCode: true, commissionRate: true, commissionType: true, commissionCap: true } },
          property: { select: { id: true, title: true, slug: true, price: true, currency: true } },
          user: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
      }),
      prisma.commission.count({ where: where as any }),
    ])

    res.json({ commissions, total, page, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/COMMISSIONS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/stats", requireAdmin, requirePermission("commissions", "read"), async (req: Request, res: Response) => {
  try {
    const [total, pending, paid, paidAgg] = await Promise.all([
      prisma.commission.count(),
      prisma.commission.count({ where: { status: "PENDING" } }),
      prisma.commission.count({ where: { status: "PAID" } }),
      prisma.commission.aggregate({ where: { status: "PAID" }, _sum: { amount: true } }),
    ])
    res.json({ total, pending, paid, totalPaidAmount: paidAgg._sum.amount || 0 })
  } catch (error) {
    console.error("[ADMIN/COMMISSIONS]", "Stats error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/agents/:agentId/commissions", requireAdmin, requirePermission("commissions", "read"), async (req: Request, res: Response) => {
  try {
    const agentId = String(req.params.agentId)
    const commissions = await prisma.commission.findMany({
      where: { aplAgentId: agentId },
      orderBy: { createdAt: "desc" },
      include: {
        property: { select: { id: true, title: true, slug: true, price: true, currency: true, images: true } },
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    })
    res.json({ commissions })
  } catch (error) {
    console.error("[ADMIN/COMMISSIONS]", "Agent commissions error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/agents/:agentId/referrals", requireAdmin, requirePermission("commissions", "read"), async (req: Request, res: Response) => {
  try {
    const agentId = String(req.params.agentId)
    const users = await prisma.user.findMany({
      where: { aplAgentId: agentId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, firstName: true, lastName: true, email: true, phone: true,
        category: true, accountStatus: true, kycStatus: true, createdAt: true,
        _count: { select: { properties: true } },
        properties: {
          select: { id: true, title: true, slug: true, price: true, currency: true, propertyType: true, moderationStatus: true, city: true, createdAt: true, images: true },
          orderBy: { createdAt: "desc" },
        },
      },
    })
    res.json({ users })
  } catch (error) {
    console.error("[ADMIN/COMMISSIONS]", "Agent referrals error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", requireAdmin, requirePermission("commissions", "read"), async (req: Request, res: Response) => {
  try {
    const commission = await prisma.commission.findUnique({
      where: { id: String(req.params.id) },
      include: {
        aplAgent: { select: { id: true, fullName: true, agentCode: true } },
        property: { select: { id: true, title: true, slug: true, price: true, currency: true } },
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    })
    if (!commission) { res.status(404).json({ error: "Commission not found" }); return }
    res.json({ commission })
  } catch (error) {
    console.error("[ADMIN/COMMISSIONS]", "Get error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, requirePermission("commissions", "write"), async (req: Request, res: Response) => {
  try {
    const data: Record<string, unknown> = {}
    if (req.body.amount !== undefined) data.amount = req.body.amount
    if (req.body.currency) data.currency = req.body.currency
    if (req.body.notes !== undefined) data.notes = req.body.notes
    if (req.body.status) {
      data.status = req.body.status
      if (req.body.status === "PAID") data.paidAt = req.body.paidAt || new Date()
      if (req.body.status === "PENDING") data.paidAt = null
    }
    if (req.body.paidAt !== undefined) data.paidAt = req.body.paidAt

    const commission = await prisma.commission.update({
      where: { id: String(req.params.id) },
      data,
      include: {
        aplAgent: { select: { id: true, fullName: true, agentCode: true } },
        property: { select: { id: true, title: true, slug: true, price: true, currency: true } },
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    })
    res.json({ commission })
  } catch (error) {
    console.error("[ADMIN/COMMISSIONS]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/mark-paid", requireAdmin, requirePermission("commissions", "write"), async (req: Request, res: Response) => {
  try {
    const commission = await prisma.commission.update({
      where: { id: String(req.params.id) },
      data: { status: "PAID", paidAt: req.body.paidAt ? new Date(req.body.paidAt) : new Date() },
      include: {
        aplAgent: { select: { id: true, fullName: true, agentCode: true } },
        property: { select: { id: true, title: true, slug: true, price: true, currency: true } },
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    })
    res.json({ commission })
  } catch (error) {
    console.error("[ADMIN/COMMISSIONS]", "Mark paid error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/mark-unpaid", requireAdmin, requirePermission("commissions", "write"), async (req: Request, res: Response) => {
  try {
    const commission = await prisma.commission.update({
      where: { id: String(req.params.id) },
      data: { status: "PENDING", paidAt: null },
      include: {
        aplAgent: { select: { id: true, fullName: true, agentCode: true } },
        property: { select: { id: true, title: true, slug: true, price: true, currency: true } },
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    })
    res.json({ commission })
  } catch (error) {
    console.error("[ADMIN/COMMISSIONS]", "Mark unpaid error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/bulk", requireAdmin, requirePermission("commissions", "write"), async (req: Request, res: Response) => {
  try {
    const { ids, action } = req.body as { ids?: string[]; action?: string }
    if (!ids?.length || !action) { res.status(400).json({ error: "ids and action are required" }); return }

    switch (action) {
      case "mark-paid":
        await prisma.commission.updateMany({ where: { id: { in: ids } }, data: { status: "PAID", paidAt: new Date() } })
        break
      case "mark-unpaid":
        await prisma.commission.updateMany({ where: { id: { in: ids } }, data: { status: "PENDING", paidAt: null } })
        break
      default:
        res.status(400).json({ error: `Unknown action: ${action}` }); return
    }

    res.json({ success: true, affected: ids.length })
  } catch (error) {
    console.error("[ADMIN/COMMISSIONS]", "Bulk action error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router