import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { isOwnerOrAdmin } from "../lib/tenant-access"

/**
 * Leases. One active lease per tenant. The owner sets rent, deposit, due day
 * and the escalation rate; the platform enforces the 3-month notice window
 * before any rent increase takes effect. APL representatives have no access:
 * a lease is private between the owner and the tenant.
 */

const router = Router()

const LEASE_SELECT = {
  id: true,
  tenantId: true,
  propertyId: true,
  unitId: true,
  startDate: true,
  endDate: true,
  depositAmount: true,
  monthlyRent: true,
  rentDueDay: true,
  lateFeeRate: true,
  gracePeriodDays: true,
  escalationRate: true,
  escalationNoticeDays: true,
  nextRentReviewDate: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  tenant: {
    select: {
      id: true, isActive: true,
      user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
    },
  },
  property: { select: { id: true, title: true, city: true, region: true, agentId: true } },
  unit: { select: { id: true, label: true, configuration: true } },
} as const

function isAdmin(req: Request): boolean {
  return req.user?.role === "ADMIN" || req.user?.authMethod === "admin"
}

function parseDate(v: unknown): Date | null {
  if (typeof v !== "string" || !v) return null
  const d = new Date(v)
  return isNaN(d.getTime()) ? null : d
}

const DAY_MS = 24 * 60 * 60 * 1000

function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * DAY_MS)
}

function toNumber(v: unknown, fallback: number | null): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN
  return Number.isFinite(n) ? n : fallback
}

// GET /api/leases — owner sees their property leases; tenant sees own leases.
router.get("/", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const status = typeof req.query.status === "string" ? req.query.status : undefined
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined

    let where: Record<string, unknown> = {}
    if (status) where.status = status
    if (propertyId) where.propertyId = propertyId

    if (!isAdmin(req)) {
      where = {
        ...where,
        OR: [
          { property: { agentId: req.user.userId } },
          { tenant: { userId: req.user.userId } },
        ],
      }
    }

    const leases = await prisma.lease.findMany({
      where: where as never,
      select: LEASE_SELECT,
      orderBy: { createdAt: "desc" },
    })
    res.json({ leases })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// GET /api/leases/:id
router.get("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const lease = await prisma.lease.findUnique({ where: { id: String(req.params.id) }, select: LEASE_SELECT })
    if (!lease) {
      res.status(404).json({ error: "Lease not found" })
      return
    }
    const tenantUserId = lease.tenant?.user?.id
    const allowed =
      isAdmin(req) ||
      lease.property.agentId === req.user.userId ||
      tenantUserId === req.user.userId
    if (!allowed) {
      res.status(403).json({ error: "Not authorized to view this lease" })
      return
    }
    res.json({ lease })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/leases — owner/agent creates a lease for a tenant on their unit.
router.post(
  "/",
  authenticate,
  rateLimitMiddleware({ max: 60, windowMs: 60_000, name: "lease-create" }),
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
      const startDate = parseDate(body.startDate)
      if (!startDate) {
        res.status(400).json({ error: "A valid startDate is required" })
        return
      }

      const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: {
          id: true,
          propertyUnitId: true,
          propertyUnit: { select: { propertyId: true, property: { select: { agentId: true } } } },
        },
      })
      if (!tenant) {
        res.status(404).json({ error: "Tenant not found" })
        return
      }
      const property = tenant.propertyUnit.property
      if (!isOwnerOrAdmin({ agentId: property.agentId }, req.user)) {
        res.status(403).json({ error: "Not authorized to create a lease for this tenant" })
        return
      }

      const active = await prisma.lease.findFirst({ where: { tenantId, status: "ACTIVE" }, select: { id: true } })
      if (active) {
        res.status(409).json({ error: "This tenant already has an active lease" })
        return
      }

      const endDate = parseDate(body.endDate)
      const escalationRate = toNumber(body.escalationRate, null)
      if (escalationRate !== null && (escalationRate < 0 || escalationRate > 1)) {
        res.status(400).json({ error: "escalationRate must be between 0 and 1" })
        return
      }
      const noticeDays = toNumber(body.escalationNoticeDays, 90) ?? 90

      const lease = await prisma.lease.create({
        data: {
          tenantId,
          propertyId: tenant.propertyUnit.propertyId,
          unitId: tenant.propertyUnitId,
          startDate,
          endDate,
          depositAmount: toNumber(body.depositAmount, null),
          monthlyRent: toNumber(body.monthlyRent, null),
          rentDueDay: toNumber(body.rentDueDay, 5) ?? 5,
          lateFeeRate: toNumber(body.lateFeeRate, null),
          gracePeriodDays: toNumber(body.gracePeriodDays, 0) ?? 0,
          escalationRate,
          escalationNoticeDays: noticeDays,
          nextRentReviewDate: parseDate(body.nextRentReviewDate),
        },
        select: LEASE_SELECT,
      })
      res.status(201).json({ lease })
    } catch {
      res.status(500).json({ error: "Internal server error" })
    }
  }
)

async function loadManagedLease(req: Request) {
  const lease = await prisma.lease.findUnique({
    where: { id: String(req.params.id) },
    select: {
      id: true,
      propertyId: true,
      unitId: true,
      tenantId: true,
      monthlyRent: true,
      depositAmount: true,
      rentDueDay: true,
      lateFeeRate: true,
      gracePeriodDays: true,
      escalationRate: true,
      escalationNoticeDays: true,
      nextRentReviewDate: true,
      status: true,
      property: { select: { agentId: true } },
    },
  })
  return lease
}

// GET /api/leases/:id/escalation-preview — shows the next rent and the notice date.
router.get("/:id/escalation-preview", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const lease = await loadManagedLease(req)
    if (!lease) {
      res.status(404).json({ error: "Lease not found" })
      return
    }
    if (!isOwnerOrAdmin({ agentId: lease.property.agentId }, req.user)) {
      res.status(403).json({ error: "Not authorized to view this lease" })
      return
    }
    const rate = lease.escalationRate ? Number(lease.escalationRate) : 0
    const current = lease.monthlyRent ? Number(lease.monthlyRent) : 0
    const nextRent = Math.round(current * (1 + rate) * 100) / 100
    const reviewDate = lease.nextRentReviewDate ?? new Date()
    const noticeDate = new Date(reviewDate.getTime() - lease.escalationNoticeDays * 24 * 60 * 60 * 1000)
    res.json({
      currentRent: current,
      escalationRate: rate,
      nextRent,
      effectiveDate: reviewDate.toISOString(),
      noticeDate: noticeDate.toISOString(),
      earliestNoticeDate: noticeDate.toISOString(),
    })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// PATCH /api/leases/:id — update lease terms.
router.patch("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const lease = await loadManagedLease(req)
    if (!lease) {
      res.status(404).json({ error: "Lease not found" })
      return
    }
    if (!isOwnerOrAdmin({ agentId: lease.property.agentId }, req.user)) {
      res.status(403).json({ error: "Not authorized to edit this lease" })
      return
    }

    const body = req.body as Record<string, unknown>

    // A rent increase may only take effect after the full notice period. A rent
    // decrease is always allowed.
    if (body.monthlyRent !== undefined) {
      const nextRent = toNumber(body.monthlyRent, null)
      if (nextRent === null) {
        res.status(400).json({ error: "monthlyRent must be a number" })
        return
      }
      const currentRent = lease.monthlyRent ? Number(lease.monthlyRent) : 0
      if (nextRent > currentRent) {
        const noticeDays = toNumber(body.escalationNoticeDays, lease.escalationNoticeDays) ?? 90
        const effective = parseDate(body.nextRentReviewDate) ?? lease.nextRentReviewDate
        const earliest = addDays(new Date(), noticeDays)
        if (!effective) {
          res.status(400).json({
            error: `A rent increase needs ${noticeDays} days notice. Set nextRentReviewDate to ${earliest.toISOString().slice(0, 10)} or later.`,
            earliestDate: earliest.toISOString(),
          })
          return
        }
        if (effective < earliest) {
          res.status(400).json({
            error: `A rent increase needs ${noticeDays} days notice. The earliest effective date is ${earliest.toISOString().slice(0, 10)}.`,
            earliestDate: earliest.toISOString(),
          })
          return
        }
      }
    }

    const data: Record<string, unknown> = {}
    if (body.startDate !== undefined) data.startDate = parseDate(body.startDate)
    if (body.endDate !== undefined) data.endDate = parseDate(body.endDate)
    if (body.depositAmount !== undefined) data.depositAmount = toNumber(body.depositAmount, null)
    if (body.monthlyRent !== undefined) data.monthlyRent = toNumber(body.monthlyRent, null)
    if (body.rentDueDay !== undefined) data.rentDueDay = toNumber(body.rentDueDay, 5)
    if (body.lateFeeRate !== undefined) data.lateFeeRate = toNumber(body.lateFeeRate, null)
    if (body.gracePeriodDays !== undefined) data.gracePeriodDays = toNumber(body.gracePeriodDays, 0)
    if (body.nextRentReviewDate !== undefined) data.nextRentReviewDate = parseDate(body.nextRentReviewDate)
    if (body.escalationNoticeDays !== undefined) data.escalationNoticeDays = toNumber(body.escalationNoticeDays, 90)
    if (body.escalationRate !== undefined) {
      const rate = toNumber(body.escalationRate, null)
      if (rate !== null && (rate < 0 || rate > 1)) {
        res.status(400).json({ error: "escalationRate must be between 0 and 1" })
        return
      }
      data.escalationRate = rate
    }
    if (body.status !== undefined && ["ACTIVE", "ENDED", "TERMINATED"].includes(String(body.status))) {
      data.status = body.status
    }
    if (Object.keys(data).length === 0) {
      res.status(400).json({ error: "No fields to update" })
      return
    }
    const updated = await prisma.lease.update({ where: { id: lease.id }, data: data as never, select: LEASE_SELECT })
    res.json({ lease: updated })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/leases/:id/renew — end this lease and start a new one with the
// escalated rent. Refuses if the 3-month notice window has not been reached.
router.post("/:id/renew", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const lease = await loadManagedLease(req)
    if (!lease) {
      res.status(404).json({ error: "Lease not found" })
      return
    }
    if (!isOwnerOrAdmin({ agentId: lease.property.agentId }, req.user)) {
      res.status(403).json({ error: "Not authorized to renew this lease" })
      return
    }
    const body = req.body as Record<string, unknown>
    const startDate = parseDate(body.startDate) ?? new Date()
    const endDate = parseDate(body.endDate)
    if (body.startDate && !parseDate(body.startDate)) {
      res.status(400).json({ error: "Invalid startDate" })
      return
    }

    const rate = lease.escalationRate ? Number(lease.escalationRate) : 0
    const requestedRent = toNumber(body.monthlyRent, null)
    const baseRent = lease.monthlyRent ? Number(lease.monthlyRent) : 0
    const newRent = requestedRent !== null ? requestedRent : Math.round(baseRent * (1 + rate) * 100) / 100

    // The increase may only start once the tenant had the full notice period.
    const noticeDays = lease.escalationNoticeDays || 90
    if (newRent > baseRent) {
      const earliestStart = addDays(new Date(), noticeDays)
      if (startDate < earliestStart) {
        res.status(400).json({
          error: `Rent increase needs ${noticeDays} days notice. The earliest effective date is ${earliestStart.toISOString().slice(0, 10)}.`,
          earliestStartDate: earliestStart.toISOString(),
        })
        return
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.lease.update({ where: { id: lease.id }, data: { status: "ENDED" } })
      return tx.lease.create({
        data: {
          tenantId: lease.tenantId,
          propertyId: lease.propertyId,
          unitId: lease.unitId,
          startDate,
          endDate,
          monthlyRent: newRent,
          depositAmount: lease.depositAmount,
          rentDueDay: lease.rentDueDay,
          lateFeeRate: lease.lateFeeRate,
          gracePeriodDays: lease.gracePeriodDays,
          escalationRate: lease.escalationRate,
          escalationNoticeDays: noticeDays,
          nextRentReviewDate: endDate ? addDays(endDate, noticeDays) : null,
          status: "ACTIVE",
        },
        select: LEASE_SELECT,
      })
    })
    res.status(201).json({ lease: result })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
