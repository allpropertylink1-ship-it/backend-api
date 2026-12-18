import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { canManageProperty, loadTenantScopeForUser } from "../lib/tenant-access"

/**
 * Announcements from the owner to the tenants of a property. A message is
 * either for every active tenant of the property or for one tenant. Tenants
 * read them in the app and can mark one as read.
 */

const router = Router()

const ANNOUNCEMENT_SELECT = {
  id: true,
  propertyId: true,
  tenantId: true,
  title: true,
  message: true,
  channel: true,
  sentAt: true,
  readBy: true,
  createdAt: true,
  property: { select: { id: true, title: true, agentId: true } },
  tenant: { select: { id: true, userId: true, user: { select: { firstName: true, lastName: true } } } },
} as const

const CHANNELS = ["IN_APP", "WHATSAPP", "EMAIL"] as const

function isAdmin(req: Request): boolean {
  return req.user?.role === "ADMIN" || req.user?.authMethod === "admin"
}

function readList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : []
}

// GET /api/announcements — managers see what they sent; a tenant sees messages
// for their property or addressed to them.
router.get("/", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : ""

    let where: Record<string, unknown> = {}
    if (propertyId) where.propertyId = propertyId

    if (!isAdmin(req)) {
      if (req.user.authMethod === "user") {
        const scope = await loadTenantScopeForUser(req.user.userId)
        if (!scope) {
          res.json({ announcements: [] })
          return
        }
        where = {
          ...(propertyId ? { propertyId } : { propertyId: scope.propertyId }),
          OR: [{ tenantId: null }, { tenantId: scope.id }],
        }
      } else {
        where = {
          ...where,
          property: { OR: [{ agentId: req.user.userId }, { agent: { aplAgentId: req.user.aplAgentId ?? "__none__" } }] },
        }
      }
    }

    const announcements = await prisma.announcement.findMany({
      where: where as never,
      select: ANNOUNCEMENT_SELECT,
      orderBy: { createdAt: "desc" },
      take: 200,
    })
    res.json({ announcements })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/announcements — manager posts to a property, or to one tenant.
router.post(
  "/",
  authenticate,
  rateLimitMiddleware({ max: 30, windowMs: 60_000, name: "announcement-create" }),
  async (req: Request, res: Response) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" })
        return
      }
      const body = req.body as Record<string, unknown>
      const title = typeof body.title === "string" ? body.title.trim() : ""
      const message = typeof body.message === "string" ? body.message.trim() : ""
      const propertyId = typeof body.propertyId === "string" ? body.propertyId : ""
      const tenantId = typeof body.tenantId === "string" && body.tenantId ? body.tenantId : null
      if (!title || !message) {
        res.status(400).json({ error: "A title and a message are required" })
        return
      }
      if (!propertyId) {
        res.status(400).json({ error: "propertyId is required" })
        return
      }
      if (!(await canManageProperty(propertyId, req.user))) {
        res.status(403).json({ error: "Not authorized to post to this property" })
        return
      }

      if (tenantId) {
        const tenant = await prisma.tenant.findUnique({
          where: { id: tenantId },
          select: { propertyUnit: { select: { propertyId: true } } },
        })
        if (!tenant || tenant.propertyUnit.propertyId !== propertyId) {
          res.status(400).json({ error: "That tenant is not on this property" })
          return
        }
      }

      const channel = typeof body.channel === "string" && (CHANNELS as readonly string[]).includes(body.channel)
        ? body.channel
        : "IN_APP"

      const created = await prisma.announcement.create({
        data: {
          propertyId,
          tenantId,
          title,
          message,
          channel: channel as never,
          sentAt: new Date(),
        },
        select: ANNOUNCEMENT_SELECT,
      })
      res.status(201).json({ announcement: created })
    } catch {
      res.status(500).json({ error: "Internal server error" })
    }
  }
)

// POST /api/announcements/:id/read — the tenant marks a message as read.
router.post("/:id/read", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user || req.user.authMethod !== "user") {
      res.status(403).json({ error: "This endpoint requires a member account" })
      return
    }
    const announcement = await prisma.announcement.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, propertyId: true, tenantId: true, readBy: true },
    })
    if (!announcement) {
      res.status(404).json({ error: "Announcement not found" })
      return
    }
    const scope = await loadTenantScopeForUser(req.user.userId)
    const allowed =
      scope &&
      scope.propertyId === announcement.propertyId &&
      (announcement.tenantId === null || announcement.tenantId === scope.id)
    if (!allowed) {
      res.status(403).json({ error: "Not authorized to read this announcement" })
      return
    }
    const readBy = readList(announcement.readBy)
    if (!readBy.includes(req.user.userId)) readBy.push(req.user.userId)
    const updated = await prisma.announcement.update({
      where: { id: announcement.id },
      data: { readBy: readBy as never },
      select: ANNOUNCEMENT_SELECT,
    })
    res.json({ announcement: updated })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

// DELETE /api/announcements/:id — manager removes a message they sent.
router.delete("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" })
      return
    }
    const announcement = await prisma.announcement.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, propertyId: true },
    })
    if (!announcement) {
      res.status(404).json({ error: "Announcement not found" })
      return
    }
    if (!(await canManageProperty(announcement.propertyId, req.user))) {
      res.status(403).json({ error: "Not authorized to delete this announcement" })
      return
    }
    await prisma.announcement.delete({ where: { id: announcement.id } })
    res.json({ success: true })
  } catch {
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
