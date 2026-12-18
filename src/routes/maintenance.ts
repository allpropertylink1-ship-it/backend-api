import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { canManageTenant, loadTenantScope, loadTenantScopeForUser } from "../lib/tenant-access"

/**
 * Maintenance requests. The tenant raises a request for their own unit; the
 * owner, agent or APL representative who manages the property replies and moves
 * the status along. Reps can see these because they arrange the repairs.
 */

const router = Router()

const REQUEST_SELECT = {
  id: true,
  tenantId: true,
  propertyId: true,
  unitId: true,
  title: true,
  description: true,
  status: true,
  priority: true,
  photos: true,
  ownerNote: true,
  assignedToId: true,
  resolvedAt: true,
  createdAt: true,
  updatedAt: true,
  tenant: {
    select: {
      userId: true,
      user: { select: { firstName: true, lastName: true, email: true, phone: true } },
      propertyUnit: {
        select: {
          label: true, configuration: true,
          property: { select: { id: true, title: true, city: true, agentId: true } },
        },
      },
    },
  },
} as const

const STATUSES = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"] as const
const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const

function isAdmin(req: Request): boolean {
  return req.user?.role === "ADMIN" || req.user?.authMethod === "admin"
}

function parseDate(v: unknown): Date | null {
  if (typeof v !== "string" || !v) return null
  const d = new Date(v)
  return isNaN(d.getTime()) ? null : d
}

// GET /api/maintenance — tenant sees own requests; managers see their property's.
router.get("/", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const status = typeof req.query.status === "string" ? req.query.status : ""
    const where: Record<string, unknown> = {}
    if (status && (STATUSES as readonly string[]).includes(status)) where.status = status

    if (!isAdmin(req)) {
      where.OR = [
        { tenant: { userId: req.user.userId } },
        { property: { agentId: req.user.userId } },
        { property: { agent: { aplAgentId: req.user.aplAgentId ?? "__none__" } } },
      ]
    }

    const requests = await prisma.maintenanceRequest.findMany({
      where: where as never,
      select: REQUEST_SELECT,
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 300,
    })
    res.json({ requests })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/maintenance — the tenant raises a request for their own unit.
router.post(
  "/",
  authenticate,
  rateLimitMiddleware({ max: 20, windowMs: 60_000, name: "maintenance-create" }),
  async (req: Request, res: Response) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" })
        return
      }
      if (req.user.authMethod !== "user") {
        res.status(403).json({ error: "This endpoint requires a member account" })
        return
      }
      const scope = await loadTenantScopeForUser(req.user.userId)
      if (!scope) {
        res.status(404).json({ error: "No tenant record for this account" })
        return
      }
      if (!scope.isActive) {
        res.status(403).json({ error: "This tenancy is no longer active" })
        return
      }
      const body = req.body as Record<string, unknown>
      const title = typeof body.title === "string" ? body.title.trim() : ""
      const description = typeof body.description === "string" ? body.description.trim() : ""
      if (!title || !description) {
        res.status(400).json({ error: "A title and a description are required" })
        return
      }
      const priority = typeof body.priority === "string" && (PRIORITIES as readonly string[]).includes(body.priority)
        ? body.priority
        : "MEDIUM"

      const created = await prisma.maintenanceRequest.create({
        data: {
          tenantId: scope.id,
          propertyId: scope.propertyId,
          unitId: scope.unitId,
          title,
          description,
          priority: priority as never,
          photos: Array.isArray(body.photos) ? (body.photos as never) : undefined,
        },
        select: REQUEST_SELECT,
      })
      res.status(201).json({ request: created })
    } catch {
      res.status(500).json({ error: "Internal server error" })
    }
  }
)

// PATCH /api/maintenance/:id — manager replies and moves the status along.
router.patch("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const existing = await prisma.maintenanceRequest.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, tenantId: true },
    })
    if (!existing) {
      res.status(404).json({ error: "Request not found" })
      return
    }
    const scope = await loadTenantScope(existing.tenantId)
    if (!scope) {
      res.status(404).json({ error: "Request not found" })
      return
    }
    if (!canManageTenant(scope, req.user)) {
      res.status(403).json({ error: "Not authorized to update this request" })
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
      data.resolvedAt = body.status === "RESOLVED" ? parseDate(body.resolvedAt) ?? new Date() : null
    }
    if (body.priority !== undefined) {
      if (!(PRIORITIES as readonly string[]).includes(String(body.priority))) {
        res.status(400).json({ error: "Invalid priority" })
        return
      }
      data.priority = body.priority
    }
    if (body.ownerNote !== undefined) data.ownerNote = body.ownerNote ? String(body.ownerNote).trim() : null
    if (body.assignedToId !== undefined) data.assignedToId = body.assignedToId ? String(body.assignedToId) : null
    if (Object.keys(data).length === 0) {
      res.status(400).json({ error: "No fields to update" })
      return
    }
    const updated = await prisma.maintenanceRequest.update({
      where: { id: existing.id },
      data: data as never,
      select: REQUEST_SELECT,
    })
    res.json({ request: updated })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
