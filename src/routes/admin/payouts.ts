import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"

const router = Router()

router.get("/", requireAdmin, requirePermission("payouts", "read"), async (req: Request, res: Response) => {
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
      where.aplAgent = { fullName: { contains: search, mode: "insensitive" } }
    }

    const [payouts, total] = await Promise.all([
      prisma.payout.findMany({
        where: where as any,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
          properties: {
            include: {
              property: { select: { id: true, title: true, slug: true, price: true, city: true } },
            },
          },
        },
      }),
      prisma.payout.count({ where: where as any }),
    ])

    const mapped = payouts.map((p) => ({
      ...p,
      properties: p.properties.map((pp) => pp.property),
    }))

    res.json({ payouts: mapped, total, page, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/PAYOUTS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/stats", requireAdmin, requirePermission("payouts", "read"), async (req: Request, res: Response) => {
  try {
    const [total, pending, paid, paidAgg] = await Promise.all([
      prisma.payout.count(),
      prisma.payout.count({ where: { status: "PENDING" } }),
      prisma.payout.count({ where: { status: "PAID" } }),
      prisma.payout.aggregate({ where: { status: "PAID" }, _sum: { amount: true } }),
    ])
    res.json({ total, pending, paid, totalPaidAmount: paidAgg._sum.amount || 0 })
  } catch (error) {
    console.error("[ADMIN/PAYOUTS]", "Stats error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/available-properties/:agentId", requireAdmin, requirePermission("payouts", "read"), async (req: Request, res: Response) => {
  try {
    const referedUserIds = await prisma.user.findMany({
      where: { aplAgentId: req.params.agentId as string, deletedAt: null },
      select: { id: true },
    })
    const userIds = referedUserIds.map((u) => u.id)
    if (userIds.length === 0) { res.json({ properties: [] }); return }

    const properties = await prisma.property.findMany({
      where: {
        agentId: { in: userIds },
        deletedAt: null,
      },
      select: { id: true, title: true, slug: true, price: true, city: true, propertyType: true },
      orderBy: { createdAt: "desc" },
    })
    res.json({ properties })
  } catch (error) {
    console.error("[ADMIN/PAYOUTS]", "Available properties error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/", requireAdmin, requirePermission("payouts", "write"), async (req: Request, res: Response) => {
  try {
    const { aplAgentId, amount, currency, method, reference, notes, propertyIds } = req.body
    if (!aplAgentId || amount === undefined) {
      res.status(400).json({ error: "aplAgentId and amount are required" }); return
    }
    const agent = await prisma.aplAgent.findUnique({ where: { id: aplAgentId } })
    if (!agent) { res.status(404).json({ error: "APL Representative not found" }); return }

    const payout = await prisma.payout.create({
      data: {
        aplAgentId,
        amount,
        currency: currency || "KES",
        method: method || "MPESA",
        reference: reference || null,
        notes: notes || null,
        status: "PENDING",
        properties: (propertyIds as string[] || []).length > 0
          ? { create: (propertyIds as string[]).map((propertyId: string) => ({ propertyId })) }
          : undefined,
      },
      include: {
        aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
        properties: {
          include: {
            property: { select: { id: true, title: true, slug: true, price: true, city: true } },
          },
        },
      },
    })
    res.status(201).json({ payout: { ...payout, properties: payout.properties.map((pp) => pp.property) } })
  } catch (error) {
    console.error("[ADMIN/PAYOUTS]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/batch", requireAdmin, requirePermission("payouts", "write"), async (req: Request, res: Response) => {
  try {
    const { payouts } = req.body
    if (!Array.isArray(payouts) || payouts.length === 0) {
      res.status(400).json({ error: "payouts array is required" }); return
    }
    const created = await prisma.$transaction(
      payouts.map((p: { aplAgentId: string; amount: number; currency?: string; method?: string; reference?: string; notes?: string; propertyIds?: string[] }) =>
        prisma.payout.create({
          data: {
            aplAgentId: p.aplAgentId,
            amount: p.amount,
            currency: p.currency || "KES",
            method: p.method || "MPESA",
            reference: p.reference || null,
            notes: p.notes || null,
            status: "PENDING",
            properties: (p.propertyIds || []).length > 0
              ? { create: p.propertyIds!.map((propertyId: string) => ({ propertyId })) }
              : undefined,
          },
          include: {
            aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
            properties: {
              include: {
                property: { select: { id: true, title: true, slug: true, price: true, city: true } },
              },
            },
          },
        })
      )
    )
    res.status(201).json({ payouts: created.map((p) => ({ ...p, properties: p.properties.map((pp) => pp.property) })) })
  } catch (error) {
    console.error("[ADMIN/PAYOUTS]", "Batch create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, requirePermission("payouts", "write"), async (req: Request, res: Response) => {
  try {
    const existing = await prisma.payout.findUnique({ where: { id: String(req.params.id) } })
    if (!existing) { res.status(404).json({ error: "Payout not found" }); return }
    if (existing.status !== "PENDING") { res.status(400).json({ error: "Only pending payouts can be edited" }); return }

    const data: Record<string, unknown> = {}
    if (req.body.amount !== undefined) data.amount = req.body.amount
    if (req.body.method) data.method = req.body.method
    if (req.body.reference !== undefined) data.reference = req.body.reference
    if (req.body.notes !== undefined) data.notes = req.body.notes

    const payout = await prisma.payout.update({
      where: { id: String(req.params.id) },
      data,
      include: {
        aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
        properties: {
          include: {
            property: { select: { id: true, title: true, slug: true, price: true, city: true } },
          },
        },
      },
    })
    res.json({ payout: { ...payout, properties: payout.properties.map((pp) => pp.property) } })
  } catch (error) {
    console.error("[ADMIN/PAYOUTS]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/mark-paid", requireAdmin, requirePermission("payouts", "write"), async (req: Request, res: Response) => {
  try {
    const payout = await prisma.payout.update({
      where: { id: String(req.params.id) },
      data: { status: "PAID", paidAt: new Date() },
      include: {
        aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
        properties: {
          include: {
            property: { select: { id: true, title: true, slug: true, price: true, city: true } },
          },
        },
      },
    })
    res.json({ payout: { ...payout, properties: payout.properties.map((pp) => pp.property) } })
  } catch (error) {
    console.error("[ADMIN/PAYOUTS]", "Mark paid error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/cancel", requireAdmin, requirePermission("payouts", "write"), async (req: Request, res: Response) => {
  try {
    const existing = await prisma.payout.findUnique({ where: { id: String(req.params.id) } })
    if (!existing) { res.status(404).json({ error: "Payout not found" }); return }
    if (existing.status !== "PENDING") { res.status(400).json({ error: "Only pending payouts can be cancelled" }); return }

    const payout = await prisma.payout.update({
      where: { id: String(req.params.id) },
      data: { status: "CANCELLED" },
      include: {
        aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
        properties: {
          include: {
            property: { select: { id: true, title: true, slug: true, price: true, city: true } },
          },
        },
      },
    })
    res.json({ payout: { ...payout, properties: payout.properties.map((pp) => pp.property) } })
  } catch (error) {
    console.error("[ADMIN/PAYOUTS]", "Cancel error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", requireAdmin, requirePermission("payouts", "write"), async (req: Request, res: Response) => {
  try {
    const existing = await prisma.payout.findUnique({ where: { id: String(req.params.id) } })
    if (!existing) { res.status(404).json({ error: "Payout not found" }); return }
    if (existing.status !== "PENDING") { res.status(400).json({ error: "Only pending payouts can be deleted" }); return }

    await prisma.payout.delete({ where: { id: String(req.params.id) } })
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/PAYOUTS]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/bulk", requireAdmin, requirePermission("payouts", "write"), async (req: Request, res: Response) => {
  try {
    const { ids, action } = req.body as { ids?: string[]; action?: string }
    if (!ids?.length || !action) { res.status(400).json({ error: "ids and action are required" }); return }

    switch (action) {
      case "mark-paid":
        await prisma.payout.updateMany({ where: { id: { in: ids }, status: "PENDING" }, data: { status: "PAID" } })
        break
      case "cancel":
        await prisma.payout.updateMany({ where: { id: { in: ids }, status: "PENDING" }, data: { status: "CANCELLED" } })
        break
      case "delete":
        await prisma.payout.deleteMany({ where: { id: { in: ids }, status: "PENDING" } })
        break
      default:
        res.status(400).json({ error: `Unknown action: ${action}` }); return
    }

    res.json({ success: true, affected: ids.length })
  } catch (error) {
    console.error("[ADMIN/PAYOUTS]", "Bulk action error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
