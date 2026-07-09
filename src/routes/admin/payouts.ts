import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { authenticate, requireRole } from "../../middleware/auth"

const router = Router()

router.get("/", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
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
        },
      }),
      prisma.payout.count({ where: where as any }),
    ])

    res.json({ payouts, total, page, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/PAYOUTS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/stats", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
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

router.post("/", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const { aplAgentId, amount, currency, method, reference, notes } = req.body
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
      },
      include: {
        aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
      },
    })
    res.status(201).json({ payout })
  } catch (error) {
    console.error("[ADMIN/PAYOUTS]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/batch", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const { payouts } = req.body
    if (!Array.isArray(payouts) || payouts.length === 0) {
      res.status(400).json({ error: "payouts array is required" }); return
    }
    const created = await prisma.$transaction(
      payouts.map((p: { aplAgentId: string; amount: number; currency?: string; method?: string; reference?: string; notes?: string }) =>
        prisma.payout.create({
          data: {
            aplAgentId: p.aplAgentId,
            amount: p.amount,
            currency: p.currency || "KES",
            method: p.method || "MPESA",
            reference: p.reference || null,
            notes: p.notes || null,
            status: "PENDING",
          },
          include: {
            aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
          },
        })
      )
    )
    res.status(201).json({ payouts: created })
  } catch (error) {
    console.error("[ADMIN/PAYOUTS]", "Batch create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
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
      },
    })
    res.json({ payout })
  } catch (error) {
    console.error("[ADMIN/PAYOUTS]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/mark-paid", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const payout = await prisma.payout.update({
      where: { id: String(req.params.id) },
      data: { status: "PAID", paidAt: new Date() },
      include: {
        aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
      },
    })
    res.json({ payout })
  } catch (error) {
    console.error("[ADMIN/PAYOUTS]", "Mark paid error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/cancel", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const existing = await prisma.payout.findUnique({ where: { id: String(req.params.id) } })
    if (!existing) { res.status(404).json({ error: "Payout not found" }); return }
    if (existing.status !== "PENDING") { res.status(400).json({ error: "Only pending payouts can be cancelled" }); return }

    const payout = await prisma.payout.update({
      where: { id: String(req.params.id) },
      data: { status: "CANCELLED" },
      include: {
        aplAgent: { select: { id: true, fullName: true, email: true, agentCode: true } },
      },
    })
    res.json({ payout })
  } catch (error) {
    console.error("[ADMIN/PAYOUTS]", "Cancel error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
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

export default router
