import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { getTenantForUser, isPropertyManager } from "../lib/tenant-access"

/**
 * Tenant records. One tenant per unit, linked to an existing User account.
 * Owners, agents and admins manage tenants on their own properties; the
 * tenant account itself can only read its own record.
 */

const router = Router()

const TENANT_SELECT = {
  id: true,
  userId: true,
  propertyUnitId: true,
  moveInDate: true,
  isActive: true,
  notes: true,
  emergencyContactName: true,
  emergencyContactPhone: true,
  emergencyContactRelation: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
  propertyUnit: {
    select: {
      id: true, label: true, configuration: true,
      property: { select: { id: true, title: true, internalName: true, city: true, region: true, address: true, agentId: true } },
    },
  },
} as const

function isAdmin(req: Request): boolean {
  return req.user?.role === "ADMIN" || req.user?.authMethod === "admin"
}

// GET /api/tenants/me — the logged-in tenant's own record.
router.get("/me", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user || req.user.authMethod !== "user") {
      res.status(403).json({ error: "This endpoint requires a member account" })
      return
    }
    const tenant = await getTenantForUser(req.user.userId)
    if (!tenant) {
      res.status(404).json({ error: "No tenant record for this account" })
      return
    }
    res.json({ tenant })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// GET /api/tenants?propertyId=&unitId=&active= — owner/agent list.
router.get("/", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : ""
    const unitId = typeof req.query.unitId === "string" ? req.query.unitId : ""
    const active = req.query.active === "true" ? true : req.query.active === "false" ? false : undefined

    const where: Record<string, unknown> = {}
    if (active !== undefined) where.isActive = active
    if (unitId) where.propertyUnitId = unitId
    if (propertyId) where.propertyUnit = { propertyId }

    if (!isAdmin(req)) {
      where.propertyUnit = {
        ...(propertyId ? { propertyId } : {}),
        property: { agentId: req.user.userId },
      }
      if (req.user.aplAgentId) {
        where.propertyUnit = {
          ...(propertyId ? { propertyId } : {}),
          property: { OR: [{ agentId: req.user.userId }, { agent: { aplAgentId: req.user.aplAgentId } }] },
        }
      }
    }

    const tenants = await prisma.tenant.findMany({
      where: where as never,
      select: TENANT_SELECT,
      orderBy: { createdAt: "desc" },
    })
    res.json({ tenants })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/tenants — owner/agent adds a tenant to one of their units.
router.post(
  "/",
  authenticate,
  rateLimitMiddleware({ max: 60, windowMs: 60_000, name: "tenant-create" }),
  async (req: Request, res: Response) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" })
        return
      }
      const body = req.body as {
        userId?: string
        email?: string
        propertyUnitId?: string
        moveInDate?: string
        notes?: string
        emergencyContactName?: string
        emergencyContactPhone?: string
        emergencyContactRelation?: string
      }
      const { propertyUnitId } = body
      // The owner usually knows the tenant's email, not the account id.
      let userId = body.userId?.trim() || ""
      if (!userId && body.email?.trim()) {
        const account = await prisma.user.findFirst({
          where: { email: body.email.trim().toLowerCase(), deletedAt: null },
          select: { id: true },
        })
        if (account) userId = account.id
      }
      if (!userId || !propertyUnitId) {
        res.status(400).json({
          error: body.email && !body.userId
            ? "No account uses that email. The tenant must sign up first."
            : "A tenant account and a unit are required",
        })
        return
      }

      const unit = await prisma.propertyUnit.findUnique({
        where: { id: propertyUnitId },
        select: { id: true, propertyId: true, property: { select: { agentId: true, agent: { select: { aplAgentId: true } } } } },
      })
      if (!unit) {
        res.status(404).json({ error: "Unit not found" })
        return
      }
      if (!isPropertyManager({ agentId: unit.property.agentId, agent: unit.property.agent }, req.user)) {
        res.status(403).json({ error: "Not authorized to add tenants to this unit" })
        return
      }

      const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, deletedAt: true } })
      if (!user || user.deletedAt) {
        res.status(404).json({ error: "Tenant user account not found" })
        return
      }

      const existing = await prisma.tenant.findFirst({ where: { userId }, select: { id: true } })
      if (existing) {
        res.status(409).json({ error: "This account already has a tenant record" })
        return
      }
      const occupied = await prisma.tenant.findFirst({ where: { propertyUnitId, isActive: true }, select: { id: true } })
      if (occupied) {
        res.status(409).json({ error: "This unit already has an active tenant" })
        return
      }

      const tenant = await prisma.tenant.create({
        data: {
          userId,
          propertyUnitId,
          moveInDate: body.moveInDate ? new Date(body.moveInDate) : new Date(),
          notes: body.notes?.trim() || null,
          emergencyContactName: body.emergencyContactName?.trim() || null,
          emergencyContactPhone: body.emergencyContactPhone?.trim() || null,
          emergencyContactRelation: body.emergencyContactRelation?.trim() || null,
        },
        select: TENANT_SELECT,
      })
      res.status(201).json({ tenant })
    } catch {
      res.status(500).json({ error: "Internal server error" })
    }
  }
)

async function loadManagedTenant(req: Request): Promise<{ id: string; propertyId: string; agentId: string | null; aplAgentId: string | null } | null> {
  const id = String(req.params.id)
  const tenant = await prisma.tenant.findUnique({
    where: { id },
    select: {
      id: true,
      propertyUnit: { select: { propertyId: true, property: { select: { agentId: true, agent: { select: { aplAgentId: true } } } } } },
    },
  })
  if (!tenant) return null
  return {
    id: tenant.id,
    propertyId: tenant.propertyUnit.propertyId,
    agentId: tenant.propertyUnit.property.agentId,
    aplAgentId: tenant.propertyUnit.property.agent?.aplAgentId ?? null,
  }
}

// PATCH /api/tenants/:id — update contacts, notes, move-in date, active flag.
router.patch(
  "/:id",
  authenticate,
  rateLimitMiddleware({ max: 60, windowMs: 60_000, name: "tenant-update" }),
  async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const found = await loadManagedTenant(req)
    if (!found) {
      res.status(404).json({ error: "Tenant not found" })
      return
    }
    if (!isPropertyManager({ agentId: found.agentId, agent: { aplAgentId: found.aplAgentId } }, req.user)) {
      res.status(403).json({ error: "Not authorized to edit this tenant" })
      return
    }

    const body = req.body as {
      moveInDate?: string | null
      notes?: string | null
      isActive?: boolean
      emergencyContactName?: string | null
      emergencyContactPhone?: string | null
      emergencyContactRelation?: string | null
    }
    const data: Record<string, unknown> = {}
    if (body.moveInDate !== undefined) data.moveInDate = body.moveInDate ? new Date(body.moveInDate) : null
    if (body.notes !== undefined) data.notes = body.notes || null
    if (body.isActive !== undefined) data.isActive = Boolean(body.isActive)
    if (body.emergencyContactName !== undefined) data.emergencyContactName = body.emergencyContactName || null
    if (body.emergencyContactPhone !== undefined) data.emergencyContactPhone = body.emergencyContactPhone || null
    if (body.emergencyContactRelation !== undefined) data.emergencyContactRelation = body.emergencyContactRelation || null
    if (Object.keys(data).length === 0) {
      res.status(400).json({ error: "No fields to update" })
      return
    }

    const tenant = await prisma.tenant.update({ where: { id: found.id }, data: data as never, select: TENANT_SELECT })
    res.json({ tenant })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// DELETE /api/tenants/:id — deactivate (keeps history for payments/leases).
router.delete(
  "/:id",
  authenticate,
  rateLimitMiddleware({ max: 30, windowMs: 60_000, name: "tenant-delete" }),
  async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const found = await loadManagedTenant(req)
    if (!found) {
      res.status(404).json({ error: "Tenant not found" })
      return
    }
    if (!isPropertyManager({ agentId: found.agentId, agent: { aplAgentId: found.aplAgentId } }, req.user)) {
      res.status(403).json({ error: "Not authorized to remove this tenant" })
      return
    }
    await prisma.tenant.update({ where: { id: found.id }, data: { isActive: false } })
    res.json({ success: true })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
