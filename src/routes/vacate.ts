import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { canManageTenant, isOwnTenant, loadTenantScope, loadTenantScopeForUser } from "../lib/tenant-access"

/**
 * Notice to vacate. The tenant picks a move-out date and gives a reason; the
 * owner or agent accepts or declines it. Accepting records the decision only —
 * the owner still marks the tenancy ended, so the dates stay under their
 * control.
 */

const router = Router()

const NOTICE_SELECT = {
  id: true,
  tenantId: true,
  unitId: true,
  requestedMoveOutDate: true,
  reason: true,
  status: true,
  approvedAt: true,
  approvedBy: true,
  createdAt: true,
  tenant: {
    select: {
      userId: true,
      user: { select: { firstName: true, lastName: true, email: true } },
      propertyUnit: {
        select: {
          label: true, configuration: true,
          property: { select: { id: true, title: true, agentId: true } },
        },
      },
    },
  },
} as const

const STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const

function isAdmin(req: Request): boolean {
  return req.user?.role === "ADMIN" || req.user?.authMethod === "admin"
}

function parseDate(v: unknown): Date | null {
  if (typeof v !== "string" || !v) return null
  const d = new Date(v)
  return isNaN(d.getTime()) ? null : d
}

// GET /api/vacate-notices — tenant sees own notices; managers see their property.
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
      if (req.user.authMethod === "user") {
        const scope = await loadTenantScopeForUser(req.user.userId)
        if (!scope) {
          res.json({ notices: [] })
          return
        }
        where.tenantId = scope.id
      } else {
        where.unit = {
          property: {
            OR: [{ agentId: req.user.userId }, { agent: { aplAgentId: req.user.aplAgentId ?? "__none__" } }],
          },
        }
      }
    }

    const notices = await prisma.vacateNotice.findMany({
      where: where as never,
      select: NOTICE_SELECT,
      orderBy: { createdAt: "desc" },
      take: 200,
    })
    res.json({ notices })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/vacate-notices — the tenant gives notice.
router.post(
  "/",
  authenticate,
  rateLimitMiddleware({ max: 10, windowMs: 60_000, name: "vacate-create" }),
  async (req: Request, res: Response) => {
    try {
      if (!req.user || req.user.authMethod !== "user") {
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
      const moveOut = parseDate(body.requestedMoveOutDate)
      if (!moveOut) {
        res.status(400).json({ error: "A valid move-out date is required" })
        return
      }
      const open = await prisma.vacateNotice.findFirst({
        where: { tenantId: scope.id, status: "PENDING" },
        select: { id: true },
      })
      if (open) {
        res.status(409).json({ error: "You already have a notice waiting for a reply" })
        return
      }
      const created = await prisma.vacateNotice.create({
        data: {
          tenantId: scope.id,
          unitId: scope.unitId,
          requestedMoveOutDate: moveOut,
          reason: typeof body.reason === "string" && body.reason.trim() ? body.reason.trim() : null,
        },
        select: NOTICE_SELECT,
      })
      res.status(201).json({ notice: created })
    } catch {
      res.status(500).json({ error: "Internal server error" })
    }
  }
)

// PATCH /api/vacate-notices/:id — the manager accepts or declines.
router.patch("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const notice = await prisma.vacateNotice.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, tenantId: true, status: true },
    })
    if (!notice) {
      res.status(404).json({ error: "Notice not found" })
      return
    }
    const scope = await loadTenantScope(notice.tenantId)
    if (!scope || !canManageTenant(scope, req.user)) {
      res.status(403).json({ error: "Not authorized to answer this notice" })
      return
    }
    const body = req.body as Record<string, unknown>
    const status = String(body.status)
    if (!(STATUSES as readonly string[]).includes(status) || status === "PENDING") {
      res.status(400).json({ error: "status must be APPROVED or REJECTED" })
      return
    }
    const updated = await prisma.vacateNotice.update({
      where: { id: notice.id },
      data: {
        status: status as never,
        approvedAt: status === "APPROVED" ? new Date() : null,
        approvedBy: req.user.userId,
      },
      select: NOTICE_SELECT,
    })
    res.json({ notice: updated })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// GET /api/vacate-notices/:id — owner or the tenant who gave the notice.
router.get("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const notice = await prisma.vacateNotice.findUnique({
      where: { id: String(req.params.id) },
      select: NOTICE_SELECT,
    })
    if (!notice) {
      res.status(404).json({ error: "Notice not found" })
      return
    }
    const scope = await loadTenantScope(notice.tenantId)
    if (!scope || (!canManageTenant(scope, req.user) && !isOwnTenant(scope, req.user))) {
      res.status(403).json({ error: "Not authorized to view this notice" })
      return
    }
    res.json({ notice })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
