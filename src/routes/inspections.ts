import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { isOwnerOrAdmin, loadTenantScope, loadTenantScopeForUser } from "../lib/tenant-access"

/**
 * Move-in and move-out checklists. The owner or agent records each item and its
 * condition; repairCost feeds the deposit conversation. Private to the owner
 * and the tenant, like the lease.
 */

const router = Router()

const INSPECTION_SELECT = {
  id: true,
  type: true,
  tenantId: true,
  unitId: true,
  leaseId: true,
  inspectedAt: true,
  notes: true,
  status: true,
  createdAt: true,
  tenant: { select: { userId: true, user: { select: { firstName: true, lastName: true } } } },
  unit: { select: { label: true, configuration: true } },
  items: {
    select: { id: true, name: true, condition: true, notes: true, repairCost: true, photos: true },
    orderBy: { createdAt: "asc" },
  },
} as const

const CONDITIONS = ["GOOD", "FAIR", "DAMAGED", "MISSING"] as const
const TYPES = ["MOVE_IN", "MOVE_OUT"] as const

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

// GET /api/inspections — owner sees their property checklists; tenant sees own.
router.get("/", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const unitId = typeof req.query.unitId === "string" ? req.query.unitId : ""
    const tenantId = typeof req.query.tenantId === "string" ? req.query.tenantId : ""
    const where: Record<string, unknown> = {}
    if (unitId) where.unitId = unitId
    if (tenantId) where.tenantId = tenantId

    if (!isAdmin(req)) {
      if (req.user.authMethod === "user") {
        const scope = await loadTenantScopeForUser(req.user.userId)
        if (!scope) {
          res.json({ inspections: [] })
          return
        }
        where.tenantId = scope.id
      } else {
        where.unit = { property: { agentId: req.user.userId } }
      }
    }

    const inspections = await prisma.inspection.findMany({
      where: where as never,
      select: INSPECTION_SELECT,
      orderBy: { createdAt: "desc" },
      take: 100,
    })
    res.json({ inspections })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/inspections — owner records a checklist with its items.
router.post(
  "/",
  authenticate,
  rateLimitMiddleware({ max: 30, windowMs: 60_000, name: "inspection-create" }),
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
        : "MOVE_IN"
      const scope = await loadTenantScope(tenantId)
      if (!scope) {
        res.status(404).json({ error: "Tenant not found" })
        return
      }
      if (!isOwnerOrAdmin({ agentId: scope.agentId }, req.user)) {
        res.status(403).json({ error: "Not authorized to record an inspection here" })
        return
      }

      const rawItems = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : []
      const items = rawItems
        .map((item) => {
          const name = typeof item.name === "string" ? item.name.trim() : ""
          if (!name) return null
          const condition = typeof item.condition === "string" && (CONDITIONS as readonly string[]).includes(item.condition)
            ? item.condition
            : "GOOD"
          return {
            name,
            condition: condition as never,
            notes: typeof item.notes === "string" && item.notes.trim() ? item.notes.trim() : null,
            repairCost: toNumber(item.repairCost),
            photos: Array.isArray(item.photos) ? (item.photos as never) : undefined,
          }
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)

      let leaseId = typeof body.leaseId === "string" && body.leaseId ? body.leaseId : null
      if (!leaseId) {
        const active = await prisma.lease.findFirst({
          where: { tenantId, status: "ACTIVE" },
          select: { id: true },
        })
        leaseId = active?.id ?? null
      }

      const created = await prisma.inspection.create({
        data: {
          type: type as never,
          tenantId,
          unitId: scope.unitId,
          leaseId,
          inspectedAt: parseDate(body.inspectedAt) ?? new Date(),
          notes: typeof body.notes === "string" && body.notes.trim() ? body.notes.trim() : null,
          status: "APPROVED",
          items: { create: items },
        },
        select: INSPECTION_SELECT,
      })
      res.status(201).json({ inspection: created })
    } catch {
      res.status(500).json({ error: "Internal server error" })
    }
  }
)

// PATCH /api/inspections/:id — owner updates notes or the decision.
router.patch("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const existing = await prisma.inspection.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, tenantId: true },
    })
    if (!existing) {
      res.status(404).json({ error: "Inspection not found" })
      return
    }
    const scope = await loadTenantScope(existing.tenantId)
    if (!scope) {
      res.status(404).json({ error: "Inspection not found" })
      return
    }
    if (!isOwnerOrAdmin({ agentId: scope.agentId }, req.user)) {
      res.status(403).json({ error: "Not authorized to edit this inspection" })
      return
    }
    const body = req.body as Record<string, unknown>
    const data: Record<string, unknown> = {}
    if (body.notes !== undefined) data.notes = body.notes ? String(body.notes).trim() : null
    if (body.inspectedAt !== undefined) data.inspectedAt = parseDate(body.inspectedAt)
    if (body.status !== undefined && ["APPROVED", "REJECTED", "ARCHIVED"].includes(String(body.status))) {
      data.status = body.status
    }
    if (Object.keys(data).length === 0) {
      res.status(400).json({ error: "No fields to update" })
      return
    }
    const updated = await prisma.inspection.update({
      where: { id: existing.id },
      data: data as never,
      select: INSPECTION_SELECT,
    })
    res.json({ inspection: updated })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
