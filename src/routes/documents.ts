import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { isOwnerOrAdmin, loadTenantScopeForUser } from "../lib/tenant-access"

/**
 * Stored papers for a tenancy: signed lease, IDs, receipts, photos. The file
 * itself already lives at `url` (upload endpoint or an external link); this
 * route keeps the record. Private between the owner and the tenant, so an APL
 * representative has no access.
 */

const router = Router()

const DOCUMENT_SELECT = {
  id: true,
  type: true,
  name: true,
  url: true,
  mimeType: true,
  sizeBytes: true,
  tenantId: true,
  unitId: true,
  leaseId: true,
  uploadedById: true,
  createdAt: true,
  tenant: { select: { id: true, userId: true, user: { select: { firstName: true, lastName: true } } } },
  unit: { select: { id: true, label: true, configuration: true } },
} as const

const TYPES = ["SIGNED_LEASE", "TENANT_ID", "OWNER_ID", "RECEIPT", "INSPECTION_PHOTO", "OTHER"] as const

function isAdmin(req: Request): boolean {
  return req.user?.role === "ADMIN" || req.user?.authMethod === "admin"
}

// GET /api/documents — owner sees their property papers; tenant sees own.
router.get("/", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const unitId = typeof req.query.unitId === "string" ? req.query.unitId : ""
    const tenantId = typeof req.query.tenantId === "string" ? req.query.tenantId : ""
    const leaseId = typeof req.query.leaseId === "string" ? req.query.leaseId : ""
    const type = typeof req.query.type === "string" ? req.query.type : ""

    const where: Record<string, unknown> = {}
    if (unitId) where.unitId = unitId
    if (tenantId) where.tenantId = tenantId
    if (leaseId) where.leaseId = leaseId
    if (type && (TYPES as readonly string[]).includes(type)) where.type = type

    if (!isAdmin(req)) {
      if (req.user.authMethod === "user") {
        const scope = await loadTenantScopeForUser(req.user.userId)
        if (!scope) {
          res.json({ documents: [] })
          return
        }
        where.OR = [{ tenantId: scope.id }, { unitId: scope.unitId }]
      } else {
        where.OR = [
          { unit: { property: { agentId: req.user.userId } } },
          { tenant: { propertyUnit: { property: { agentId: req.user.userId } } } },
        ]
      }
    }

    const documents = await prisma.document.findMany({
      where: where as never,
      select: DOCUMENT_SELECT,
      orderBy: { createdAt: "desc" },
      take: 200,
    })
    res.json({ documents })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/documents — the owner records a file against a tenant or unit.
router.post(
  "/",
  authenticate,
  rateLimitMiddleware({ max: 60, windowMs: 60_000, name: "document-create" }),
  async (req: Request, res: Response) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" })
        return
      }
      const body = req.body as Record<string, unknown>
      const name = typeof body.name === "string" ? body.name.trim() : ""
      const url = typeof body.url === "string" ? body.url.trim() : ""
      if (!name || !url) {
        res.status(400).json({ error: "A name and a file link are required" })
        return
      }
      const type = typeof body.type === "string" && (TYPES as readonly string[]).includes(body.type)
        ? body.type
        : "OTHER"
      const tenantId = typeof body.tenantId === "string" && body.tenantId ? body.tenantId : null
      const unitId = typeof body.unitId === "string" && body.unitId ? body.unitId : null
      const leaseId = typeof body.leaseId === "string" && body.leaseId ? body.leaseId : null
      if (!tenantId && !unitId && !leaseId) {
        res.status(400).json({ error: "A tenant, unit or lease is required" })
        return
      }

      let ownerAgentId: string | null = null
      if (tenantId) {
        const tenant = await prisma.tenant.findUnique({
          where: { id: tenantId },
          select: { propertyUnit: { select: { property: { select: { agentId: true } } } } },
        })
        if (!tenant) {
          res.status(404).json({ error: "Tenant not found" })
          return
        }
        ownerAgentId = tenant.propertyUnit.property.agentId
      } else if (unitId) {
        const unit = await prisma.propertyUnit.findUnique({
          where: { id: unitId },
          select: { property: { select: { agentId: true } } },
        })
        if (!unit) {
          res.status(404).json({ error: "Unit not found" })
          return
        }
        ownerAgentId = unit.property.agentId
      } else if (leaseId) {
        const lease = await prisma.lease.findUnique({
          where: { id: leaseId },
          select: { property: { select: { agentId: true } } },
        })
        if (!lease) {
          res.status(404).json({ error: "Lease not found" })
          return
        }
        ownerAgentId = lease.property.agentId
      }

      if (!isOwnerOrAdmin({ agentId: ownerAgentId }, req.user)) {
        res.status(403).json({ error: "Not authorized to add papers here" })
        return
      }

      const size = Number(body.sizeBytes)
      const created = await prisma.document.create({
        data: {
          type: type as never,
          name,
          url,
          mimeType: typeof body.mimeType === "string" && body.mimeType ? body.mimeType : null,
          sizeBytes: Number.isFinite(size) && size > 0 ? Math.round(size) : null,
          tenantId,
          unitId,
          leaseId,
          uploadedById: req.user.userId,
        },
        select: DOCUMENT_SELECT,
      })
      res.status(201).json({ document: created })
    } catch {
      res.status(500).json({ error: "Internal server error" })
    }
  }
)

// DELETE /api/documents/:id
router.delete("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const document = await prisma.document.findUnique({
      where: { id: String(req.params.id) },
      select: {
        id: true,
        tenant: { select: { propertyUnit: { select: { property: { select: { agentId: true } } } } } },
        unit: { select: { property: { select: { agentId: true } } } },
        lease: { select: { property: { select: { agentId: true } } } },
      },
    })
    if (!document) {
      res.status(404).json({ error: "Document not found" })
      return
    }
    const agentId =
      document.tenant?.propertyUnit.property.agentId ??
      document.unit?.property.agentId ??
      document.lease?.property.agentId ??
      null
    if (!isOwnerOrAdmin({ agentId }, req.user)) {
      res.status(403).json({ error: "Not authorized to delete this document" })
      return
    }
    await prisma.document.delete({ where: { id: document.id } })
    res.json({ success: true })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
