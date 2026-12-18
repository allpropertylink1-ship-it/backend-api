import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { isOwnerOrAdmin } from "../lib/tenant-access"

/**
 * Rent and charge records. The platform moves no money: the owner (or agent)
 * records what is due, and the tenant marks a payment as paid by hand. All
 * amounts are private between the owner and the tenant, so APL representatives
 * have no access — the same rule as leases.
 */

const router = Router()

const PAYMENT_SELECT = {
  id: true,
  leaseId: true,
  tenantId: true,
  type: true,
  amount: true,
  currency: true,
  dueDate: true,
  paidDate: true,
  status: true,
  receiptUrl: true,
  lateFeeAmount: true,
  description: true,
  createdAt: true,
  tenant: {
    select: {
      id: true,
      propertyUnitId: true,
      user: { select: { id: true, firstName: true, lastName: true, email: true } },
      propertyUnit: {
        select: {
          label: true, configuration: true,
          property: { select: { id: true, title: true, agentId: true } },
        },
      },
    },
  },
} as const

const TYPES = ["RENT", "UTILITY", "DEPOSIT", "OTHER"] as const
const STATUSES = ["PENDING", "PAID", "LATE", "PARTIAL"] as const

function isAdmin(req: Request): boolean {
  return req.user?.role === "ADMIN" || req.user?.authMethod === "admin"
}

function parseDate(v: unknown): Date | null {
  if (typeof v !== "string" || !v) return null
  const d = new Date(v)
  return isNaN(d.getTime()) ? null : d
}

function toNumber(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

// GET /api/payments — owner sees payments on their properties; tenant sees own.
router.get("/", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const status = typeof req.query.status === "string" ? req.query.status : ""
    const type = typeof req.query.type === "string" ? req.query.type : ""
    const tenantId = typeof req.query.tenantId === "string" ? req.query.tenantId : ""
    const leaseId = typeof req.query.leaseId === "string" ? req.query.leaseId : ""

    const where: Record<string, unknown> = {}
    if (status && (STATUSES as readonly string[]).includes(status)) where.status = status
    if (type && (TYPES as readonly string[]).includes(type)) where.type = type
    if (tenantId) where.tenantId = tenantId
    if (leaseId) where.leaseId = leaseId

    if (!isAdmin(req)) {
      const scope = req.user.authMethod === "user"
        ? [{ tenant: { userId: req.user.userId } }, { tenant: { propertyUnit: { property: { agentId: req.user.userId } } } }]
        : [{ tenant: { propertyUnit: { property: { agentId: req.user.userId } } } }]
      where.OR = scope
    }

    const payments = await prisma.payment.findMany({
      where: where as never,
      select: PAYMENT_SELECT,
      orderBy: [{ dueDate: "desc" }, { createdAt: "desc" }],
      take: 300,
    })
    res.json({ payments })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// GET /api/payments/summary — totals for the owner dashboard or tenant page.
router.get("/summary", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const where: Record<string, unknown> = {}
    if (!isAdmin(req)) {
      where.OR = req.user.authMethod === "user"
        ? [{ tenant: { userId: req.user.userId } }, { tenant: { propertyUnit: { property: { agentId: req.user.userId } } } }]
        : [{ tenant: { propertyUnit: { property: { agentId: req.user.userId } } } }]
    }
    const rows = await prisma.payment.groupBy({
      by: ["status"],
      where: where as never,
      _sum: { amount: true },
      _count: { _all: true },
    })
    const summary = rows.map((r) => ({
      status: r.status,
      count: r._count._all,
      total: r._sum.amount ? Number(r._sum.amount) : 0,
    }))
    res.json({ summary })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/payments — owner records a charge for one of their tenants.
router.post(
  "/",
  authenticate,
  rateLimitMiddleware({ max: 60, windowMs: 60_000, name: "payment-create" }),
  async (req: Request, res: Response) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" })
        return
      }
      const body = req.body as Record<string, unknown>
      const tenantId = typeof body.tenantId === "string" ? body.tenantId : ""
      if (!tenantId) {
        res.status(400).json({ error: "tenantId is required" })
        return
      }
      const type = typeof body.type === "string" && (TYPES as readonly string[]).includes(body.type)
        ? body.type
        : "RENT"
      const amount = toNumber(body.amount)
      if (amount === null || amount <= 0) {
        res.status(400).json({ error: "amount must be a number greater than zero" })
        return
      }

      const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: {
          id: true,
          propertyUnit: { select: { property: { select: { agentId: true } } } },
          leases: { where: { status: "ACTIVE" }, select: { id: true }, take: 1 },
        },
      })
      if (!tenant) {
        res.status(404).json({ error: "Tenant not found" })
        return
      }
      if (!isOwnerOrAdmin({ agentId: tenant.propertyUnit.property.agentId }, req.user)) {
        res.status(403).json({ error: "Not authorized to record payments for this tenant" })
        return
      }

      const leaseId = typeof body.leaseId === "string" && body.leaseId
        ? body.leaseId
        : tenant.leases[0]?.id ?? null

      const payment = await prisma.payment.create({
        data: {
          tenantId,
          leaseId,
          type: type as never,
          amount,
          currency: typeof body.currency === "string" && body.currency ? body.currency : "KES",
          dueDate: parseDate(body.dueDate),
          description: typeof body.description === "string" && body.description.trim() ? body.description.trim() : null,
          status: "PENDING",
        },
        select: PAYMENT_SELECT,
      })
      res.status(201).json({ payment })
    } catch {
      res.status(500).json({ error: "Internal server error" })
    }
  }
)

async function loadPayment(id: string) {
  return prisma.payment.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      tenantId: true,
      tenant: {
        select: {
          userId: true,
          propertyUnitId: true,
          propertyUnit: { select: { property: { select: { agentId: true } } } },
        },
      },
    },
  })
}

// POST /api/payments/:id/mark-paid — the tenant marks a payment paid by hand.
router.post("/:id/mark-paid", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const payment = await loadPayment(String(req.params.id))
    if (!payment) {
      res.status(404).json({ error: "Payment not found" })
      return
    }
    const isTenant = req.user.authMethod === "user" && payment.tenant.userId === req.user.userId
    const isOwner = isOwnerOrAdmin({ agentId: payment.tenant.propertyUnit.property.agentId }, req.user)
    if (!isTenant && !isOwner) {
      res.status(403).json({ error: "Not authorized to update this payment" })
      return
    }
    if (payment.status === "PAID") {
      res.status(409).json({ error: "This payment is already marked paid" })
      return
    }
    const body = req.body as Record<string, unknown>
    const updated = await prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: "PAID",
        paidDate: parseDate(body.paidDate) ?? new Date(),
        receiptUrl: typeof body.receiptUrl === "string" && body.receiptUrl.trim() ? body.receiptUrl.trim() : undefined,
        description: typeof body.note === "string" && body.note.trim() ? body.note.trim() : undefined,
      },
      select: PAYMENT_SELECT,
    })
    res.json({ payment: updated })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// PATCH /api/payments/:id — the owner corrects a record.
router.patch("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const payment = await loadPayment(String(req.params.id))
    if (!payment) {
      res.status(404).json({ error: "Payment not found" })
      return
    }
    if (!isOwnerOrAdmin({ agentId: payment.tenant.propertyUnit.property.agentId }, req.user)) {
      res.status(403).json({ error: "Not authorized to edit this payment" })
      return
    }
    const body = req.body as Record<string, unknown>
    const data: Record<string, unknown> = {}
    if (body.status !== undefined) {
      if (!(STATUSES as readonly string[]).includes(String(body.status))) {
        res.status(400).json({ error: "Invalid status" })
        return
      }
      data.status = body.status
      if (body.status === "PAID") data.paidDate = parseDate(body.paidDate) ?? new Date()
    }
    if (body.amount !== undefined) {
      const amount = toNumber(body.amount)
      if (amount === null || amount <= 0) {
        res.status(400).json({ error: "amount must be greater than zero" })
        return
      }
      data.amount = amount
    }
    if (body.type !== undefined && (TYPES as readonly string[]).includes(String(body.type))) data.type = body.type
    if (body.dueDate !== undefined) data.dueDate = parseDate(body.dueDate)
    if (body.paidDate !== undefined) data.paidDate = parseDate(body.paidDate)
    if (body.lateFeeAmount !== undefined) data.lateFeeAmount = toNumber(body.lateFeeAmount)
    if (body.description !== undefined) data.description = body.description ? String(body.description) : null
    if (body.receiptUrl !== undefined) data.receiptUrl = body.receiptUrl ? String(body.receiptUrl) : null
    if (Object.keys(data).length === 0) {
      res.status(400).json({ error: "No fields to update" })
      return
    }
    const updated = await prisma.payment.update({ where: { id: payment.id }, data: data as never, select: PAYMENT_SELECT })
    res.json({ payment: updated })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// DELETE /api/payments/:id — the owner removes a mistaken record.
router.delete("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const payment = await loadPayment(String(req.params.id))
    if (!payment) {
      res.status(404).json({ error: "Payment not found" })
      return
    }
    if (!isOwnerOrAdmin({ agentId: payment.tenant.propertyUnit.property.agentId }, req.user)) {
      res.status(403).json({ error: "Not authorized to delete this payment" })
      return
    }
    await prisma.payment.delete({ where: { id: payment.id } })
    res.json({ success: true })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
