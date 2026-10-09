import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { auditLogStore } from "../../lib/audit"

const router = Router()

router.get("/", requireAdmin, requirePermission("messages", "read"), async (req: Request, res: Response) => {
  try {
    const search = (req.query.search as string) || ""
    const unreadOnly = req.query.unread === "1" || req.query.unread === "true"
    const unresolvedOnly = req.query.unresolved === "1" || req.query.unresolved === "true"
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))

    const where: Record<string, unknown> = {}
    if (unreadOnly) where.read = false
    if (unresolvedOnly) where.resolved = false
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { subject: { contains: search, mode: "insensitive" } },
        { message: { contains: search, mode: "insensitive" } },
      ]
    }

    const [messages, total, unreadCount] = await Promise.all([
      prisma.contactMessage.findMany({
        where: where as any,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.contactMessage.count({ where: where as any }),
      prisma.contactMessage.count({ where: { read: false } }),
    ])

    res.json({ messages, total, page, limit, totalPages: Math.ceil(total / limit), unreadCount })
  } catch (error) {
    console.error("[ADMIN/MESSAGES]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", requireAdmin, requirePermission("messages", "read"), async (req: Request, res: Response) => {
  try {
    const message = await prisma.contactMessage.findUnique({ where: { id: String(req.params.id) } })
    if (!message) {
      res.status(404).json({ error: "Message not found" })
      return
    }
    res.json({ message })
  } catch (error) {
    console.error("[ADMIN/MESSAGES]", "Detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, requirePermission("messages", "write"), async (req: Request, res: Response) => {
  try {
    const data: Record<string, unknown> = {}
    if (typeof req.body.read === "boolean") data.read = req.body.read
    if (typeof req.body.resolved === "boolean") data.resolved = req.body.resolved
    if (Object.keys(data).length === 0) {
      res.status(400).json({ error: "Nothing to update — provide read and/or resolved" })
      return
    }
    data.updatedAt = new Date()
    const previous = await prisma.contactMessage.findUnique({ where: { id: String(req.params.id) }, select: { read: true, resolved: true } })
    const message = await prisma.contactMessage.update({ where: { id: String(req.params.id) }, data })
    try {
      await auditLogStore.create({
        action: "UPDATE_MESSAGE",
        entityType: "CONTACT_MESSAGE",
        entityId: message.id,
        oldData: previous ? { read: previous.read, resolved: previous.resolved } : undefined,
        newData: { read: message.read, resolved: message.resolved, adminEmail: req.adminEmail },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }
    res.json({ message })
  } catch (error) {
    console.error("[ADMIN/MESSAGES]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", requireAdmin, requirePermission("messages", "write"), async (req: Request, res: Response) => {
  try {
    const existing = await prisma.contactMessage.findUnique({ where: { id: String(req.params.id) } })
    await prisma.contactMessage.delete({ where: { id: String(req.params.id) } })
    try {
      await auditLogStore.create({
        action: "DELETE_MESSAGE",
        entityType: "CONTACT_MESSAGE",
        entityId: String(req.params.id),
        oldData: existing ? { email: existing.email, subject: existing.subject } : undefined,
        newData: { adminEmail: req.adminEmail },
        adminId: req.adminId,
        ipAddress: req.ip,
      })
    } catch {
      // audit must never fail the request
    }
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/MESSAGES]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
