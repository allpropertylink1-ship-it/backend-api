import { Router, Request, Response } from "express"
import { Prisma } from "@prisma/client"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { invalidateCache } from "../../lib/cache-invalidate"

/**
 * Admin property request moderation. Mounted at /api/admin/property-requests.
 * Uses the existing `properties` permission for v1. Never cached.
 */

const router = Router()

const REPORT_STATUSES = ["OPEN", "REVIEWED", "DISMISSED"] as const
const REPORT_TARGETS = ["REQUEST", "RESPONSE", "MESSAGE"] as const

function queryText(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value
  return typeof raw === "string" ? raw.trim() : ""
}

function parseReason(req: Request, res: Response): string | null {
  const raw = typeof req.body?.reason === "string" ? req.body.reason.trim() : ""
  if (raw.length < 1 || raw.length > 500) {
    res.status(400).json({ error: "reason is required and must be 500 characters or less." })
    return null
  }
  return raw
}

async function audit(action: string, entityType: string, entityId: string, adminId: string | undefined, data: Record<string, unknown>, ip: string | undefined) {
  try {
    await prisma.auditLog.create({
      data: {
        action,
        entityType,
        entityId,
        newData: data as unknown as Prisma.InputJsonValue,
        ipAddress: ip || null,
      },
    })
  } catch (e) {
    console.error("[ADMIN/PROPERTY-REQUESTS]", "Audit error:", e instanceof Error ? e.message : e)
  }
}

router.get("/", requireAdmin, requirePermission("properties", "read"), async (req: Request, res: Response) => {
  try {
    const status = queryText(req.query.status).toUpperCase()
    const hidden = queryText(req.query.hidden)
    const type = queryText(req.query.type).toUpperCase()
    const purpose = queryText(req.query.purpose).toUpperCase()
    const city = queryText(req.query.city)
    const search = queryText(req.query.search)
    const rawPage = queryText(req.query.page)
    const rawLimit = queryText(req.query.limit)

    if (status && !["OPEN", "CLOSED", "EXPIRED"].includes(status)) {
      res.status(400).json({ error: 'Invalid filter "status". Use OPEN, CLOSED, or EXPIRED.' })
      return
    }
    if (hidden && !["0", "1"].includes(hidden)) {
      res.status(400).json({ error: 'Invalid filter "hidden". Use 1 for hidden, 0 for visible.' })
      return
    }
    const pageNum = rawPage ? Number(rawPage) : 1
    if (!Number.isFinite(pageNum) || !Number.isInteger(pageNum) || pageNum < 1) {
      res.status(400).json({ error: 'Invalid filter "page": must be a positive whole number.' })
      return
    }
    const limitNum = rawLimit ? Number(rawLimit) : 20
    if (!Number.isFinite(limitNum) || !Number.isInteger(limitNum) || limitNum < 1) {
      res.status(400).json({ error: 'Invalid filter "limit": must be a positive whole number.' })
      return
    }
    const page = pageNum
    const limit = Math.min(100, limitNum)

    const where: Prisma.PropertyRequestWhereInput = {}
    if (status) where.status = status as Prisma.PropertyRequestWhereInput["status"]
    if (hidden === "1") where.hiddenAt = { not: null }
    else if (hidden === "0") where.hiddenAt = null
    if (type) where.propertyType = type as Prisma.PropertyRequestWhereInput["propertyType"]
    if (purpose) where.listingPurpose = purpose as Prisma.PropertyRequestWhereInput["listingPurpose"]
    if (city) where.city = { equals: city, mode: "insensitive" }
    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { slug: { contains: search, mode: "insensitive" } },
        { user: { email: { contains: search, mode: "insensitive" } } },
      ]
    }

    const [requests, total] = await Promise.all([
      prisma.propertyRequest.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
          _count: { select: { responses: true, reports: true } },
        },
      }),
      prisma.propertyRequest.count({ where }),
    ])

    res.json({
      requests: requests.map((r) => ({
        ...r,
        responseCount: r._count.responses,
        reportCount: r._count.reports,
      })),
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
    })
  } catch (error) {
    console.error("[ADMIN/PROPERTY-REQUESTS]", "List error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/reports", requireAdmin, requirePermission("properties", "read"), async (req: Request, res: Response) => {
  try {
    const targetType = queryText(req.query.targetType).toUpperCase()
    const status = queryText(req.query.status).toUpperCase()
    const requestId = queryText(req.query.requestId)
    const rawPage = queryText(req.query.page)
    const rawLimit = queryText(req.query.limit)

    if (targetType && !(REPORT_TARGETS as readonly string[]).includes(targetType)) {
      res.status(400).json({ error: `Invalid filter "targetType". Use one of: ${REPORT_TARGETS.join(", ")}.` })
      return
    }
    if (status && !(REPORT_STATUSES as readonly string[]).includes(status)) {
      res.status(400).json({ error: `Invalid filter "status". Use one of: ${REPORT_STATUSES.join(", ")}.` })
      return
    }
    const pageNum = rawPage ? Number(rawPage) : 1
    if (!Number.isFinite(pageNum) || !Number.isInteger(pageNum) || pageNum < 1) {
      res.status(400).json({ error: 'Invalid filter "page": must be a positive whole number.' })
      return
    }
    const limitNum = rawLimit ? Number(rawLimit) : 20
    if (!Number.isFinite(limitNum) || !Number.isInteger(limitNum) || limitNum < 1) {
      res.status(400).json({ error: 'Invalid filter "limit": must be a positive whole number.' })
      return
    }
    const page = pageNum
    const limit = Math.min(100, limitNum)

    const where: Prisma.PropertyRequestReportWhereInput = {}
    if (targetType) where.targetType = targetType as Prisma.PropertyRequestReportWhereInput["targetType"]
    if (status) where.status = status as Prisma.PropertyRequestReportWhereInput["status"]
    if (requestId) where.requestId = requestId

    const [reports, total] = await Promise.all([
      prisma.propertyRequestReport.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          reporter: { select: { id: true, firstName: true, lastName: true, email: true } },
          request: { select: { id: true, title: true, slug: true, status: true, hiddenAt: true } },
          response: { select: { id: true, requestId: true, listingTitle: true, message: true, responderId: true, hiddenAt: true } },
          message: { select: { id: true, responseId: true, body: true, senderId: true, hiddenAt: true } },
        },
      }),
      prisma.propertyRequestReport.count({ where }),
    ])

    res.json({ reports, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } })
  } catch (error) {
    console.error("[ADMIN/PROPERTY-REQUESTS]", "Reports list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/reports/:id", requireAdmin, requirePermission("properties", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const status = typeof req.body?.status === "string" ? req.body.status.toUpperCase() : ""
    if (status !== "REVIEWED" && status !== "DISMISSED") {
      res.status(400).json({ error: "status must be REVIEWED or DISMISSED." })
      return
    }
    const existing = await prisma.propertyRequestReport.findUnique({ where: { id }, select: { id: true, status: true } })
    if (!existing) {
      res.status(404).json({ error: "Report not found" })
      return
    }
    const report = await prisma.propertyRequestReport.update({
      where: { id },
      data: { status, reviewedBy: req.adminId, reviewedAt: new Date() },
    })
    await audit("PROPERTY_REQUEST_REPORT_REVIEW", "PROPERTY_REQUEST_REPORT", id, req.adminId, { status, previousStatus: existing.status }, req.ip)
    res.json({ report })
  } catch (error) {
    console.error("[ADMIN/PROPERTY-REQUESTS]", "Review report error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// Read-only request detail with all replies, threads, and reports (disputes).
router.get("/requests/:id", requireAdmin, requirePermission("properties", "read"), async (req: Request, res: Response) => {
  try {
    const request = await prisma.propertyRequest.findUnique({
      where: { id: String(req.params.id) },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
        responses: {
          orderBy: { createdAt: "asc" },
          include: {
            responder: { select: { id: true, firstName: true, lastName: true, email: true } },
            messages: {
              orderBy: { createdAt: "asc" },
              include: { sender: { select: { id: true, firstName: true, lastName: true, email: true } } },
            },
          },
        },
        reports: { orderBy: { createdAt: "desc" } },
      },
    })
    if (!request) {
      res.status(404).json({ error: "Request not found" })
      return
    }
    res.json({ request })
  } catch (error) {
    console.error("[ADMIN/PROPERTY-REQUESTS]", "Detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/requests/:id/hide", requireAdmin, requirePermission("properties", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const reason = parseReason(req, res)
    if (!reason) return
    const existing = await prisma.propertyRequest.findUnique({ where: { id }, select: { id: true, hiddenAt: true } })
    if (!existing) {
      res.status(404).json({ error: "Request not found" })
      return
    }
    const request = await prisma.propertyRequest.update({
      where: { id },
      data: { hiddenAt: new Date(), hiddenBy: req.adminId, hiddenReason: reason },
    })
    await audit("PROPERTY_REQUEST_HIDE", "PROPERTY_REQUEST", id, req.adminId, { reason, previousHiddenAt: existing.hiddenAt }, req.ip)
    try { await invalidateCache("propertyRequests") } catch {}
    res.json({ success: true, request })
  } catch (error) {
    console.error("[ADMIN/PROPERTY-REQUESTS]", "Hide request error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/requests/:id/unhide", requireAdmin, requirePermission("properties", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const existing = await prisma.propertyRequest.findUnique({ where: { id }, select: { id: true } })
    if (!existing) {
      res.status(404).json({ error: "Request not found" })
      return
    }
    const request = await prisma.propertyRequest.update({
      where: { id },
      data: { hiddenAt: null, hiddenBy: null, hiddenReason: null },
    })
    await audit("PROPERTY_REQUEST_UNHIDE", "PROPERTY_REQUEST", id, req.adminId, {}, req.ip)
    try { await invalidateCache("propertyRequests") } catch {}
    res.json({ success: true, request })
  } catch (error) {
    console.error("[ADMIN/PROPERTY-REQUESTS]", "Unhide request error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/responses/:id/hide", requireAdmin, requirePermission("properties", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const reason = parseReason(req, res)
    if (!reason) return
    const existing = await prisma.propertyRequestResponse.findUnique({ where: { id }, select: { id: true, hiddenAt: true } })
    if (!existing) {
      res.status(404).json({ error: "Reply not found" })
      return
    }
    const response = await prisma.propertyRequestResponse.update({
      where: { id },
      data: { hiddenAt: new Date(), hiddenBy: req.adminId, hiddenReason: reason },
    })
    await audit("PROPERTY_REQUEST_RESPONSE_HIDE", "PROPERTY_REQUEST_RESPONSE", id, req.adminId, { reason, previousHiddenAt: existing.hiddenAt }, req.ip)
    try { await invalidateCache("propertyRequests") } catch {}
    res.json({ success: true, response })
  } catch (error) {
    console.error("[ADMIN/PROPERTY-REQUESTS]", "Hide response error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/responses/:id/unhide", requireAdmin, requirePermission("properties", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const existing = await prisma.propertyRequestResponse.findUnique({ where: { id }, select: { id: true } })
    if (!existing) {
      res.status(404).json({ error: "Reply not found" })
      return
    }
    const response = await prisma.propertyRequestResponse.update({
      where: { id },
      data: { hiddenAt: null, hiddenBy: null, hiddenReason: null },
    })
    await audit("PROPERTY_REQUEST_RESPONSE_UNHIDE", "PROPERTY_REQUEST_RESPONSE", id, req.adminId, {}, req.ip)
    try { await invalidateCache("propertyRequests") } catch {}
    res.json({ success: true, response })
  } catch (error) {
    console.error("[ADMIN/PROPERTY-REQUESTS]", "Unhide response error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/messages/:id/hide", requireAdmin, requirePermission("properties", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const reason = parseReason(req, res)
    if (!reason) return
    const existing = await prisma.propertyRequestMessage.findUnique({ where: { id }, select: { id: true, hiddenAt: true } })
    if (!existing) {
      res.status(404).json({ error: "Message not found" })
      return
    }
    const message = await prisma.propertyRequestMessage.update({
      where: { id },
      data: { hiddenAt: new Date(), hiddenBy: req.adminId, hiddenReason: reason },
    })
    await audit("PROPERTY_REQUEST_MESSAGE_HIDE", "PROPERTY_REQUEST_MESSAGE", id, req.adminId, { reason, previousHiddenAt: existing.hiddenAt }, req.ip)
    res.json({ success: true, message })
  } catch (error) {
    console.error("[ADMIN/PROPERTY-REQUESTS]", "Hide message error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/messages/:id/unhide", requireAdmin, requirePermission("properties", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const existing = await prisma.propertyRequestMessage.findUnique({ where: { id }, select: { id: true } })
    if (!existing) {
      res.status(404).json({ error: "Message not found" })
      return
    }
    const message = await prisma.propertyRequestMessage.update({
      where: { id },
      data: { hiddenAt: null, hiddenBy: null, hiddenReason: null },
    })
    await audit("PROPERTY_REQUEST_MESSAGE_UNHIDE", "PROPERTY_REQUEST_MESSAGE", id, req.adminId, {}, req.ip)
    res.json({ success: true, message })
  } catch (error) {
    console.error("[ADMIN/PROPERTY-REQUESTS]", "Unhide message error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
