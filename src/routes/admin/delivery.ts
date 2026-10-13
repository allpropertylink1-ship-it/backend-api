import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { getSmsBalance } from "../../services/sms"

const router = Router()

// GET /api/admin/delivery/overview — delivery truth at a glance: send
// volumes, failure counts, undelivered (accepted-but-no-DLR) backlog,
// and live SMS balance. Failures here are silent elsewhere (log-only),
// so this is the only place an admin can see them.
router.get("/overview", requireAdmin, requirePermission("settings", "read"), async (_req: Request, res: Response) => {
  try {
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000)
    const [
      smsTotal, smsFailed, sms24h, smsFailed24h,
      undelivered, emailTotal, emailFailed, email24h, emailFailed24h,
    ] = await Promise.all([
      prisma.smsLog.count(),
      prisma.smsLog.count({ where: { ok: false } }),
      prisma.smsLog.count({ where: { createdAt: { gte: dayAgo } } }),
      prisma.smsLog.count({ where: { createdAt: { gte: dayAgo }, ok: false } }),
      // Accepted by provider but no delivery report reconciled yet.
      prisma.smsLog.count({ where: { ok: true, deliveryStatus: null } }),
      prisma.emailLog.count(),
      prisma.emailLog.count({ where: { ok: false } }),
      prisma.emailLog.count({ where: { createdAt: { gte: dayAgo } } }),
      prisma.emailLog.count({ where: { createdAt: { gte: dayAgo }, ok: false } }),
    ])

    let balance: { ok: boolean; balance?: number; code: string; message: string }
    try {
      balance = await getSmsBalance()
    } catch (error) {
      balance = { ok: false, code: "NETWORK", message: error instanceof Error ? error.message : String(error) }
    }

    res.json({
      sms: { total: smsTotal, failed: smsFailed, last24h: sms24h, failed24h: smsFailed24h, undelivered },
      email: { total: emailTotal, failed: emailFailed, last24h: email24h, failed24h: emailFailed24h },
      balance,
    })
  } catch (error) {
    console.error("[ADMIN/DELIVERY]", "Overview error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// GET /api/admin/delivery/sms?page&limit&failedOnly&search
router.get("/sms", requireAdmin, requirePermission("settings", "read"), async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))
    const failedOnly = req.query.failedOnly === "1" || req.query.failedOnly === "true"
    const search = (req.query.search as string) || ""

    const where: Record<string, unknown> = {}
    if (failedOnly) where.ok = false
    if (search) {
      where.OR = [
        { phone: { contains: search, mode: "insensitive" } },
        { messageId: { contains: search, mode: "insensitive" } },
        { code: { contains: search, mode: "insensitive" } },
      ]
    }

    const [logs, total] = await Promise.all([
      prisma.smsLog.findMany({
        where: where as any,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, phone: true, senderId: true, purpose: true, ok: true,
          code: true, providerMessage: true, messageId: true,
          deliveryStatus: true, deliveredAt: true, cost: true, createdAt: true,
        },
      }),
      prisma.smsLog.count({ where: where as any }),
    ])

    res.json({ logs, total, page, limit, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/DELIVERY]", "SMS log error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// GET /api/admin/delivery/email?page&limit&failedOnly&search
router.get("/email", requireAdmin, requirePermission("settings", "read"), async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))
    const failedOnly = req.query.failedOnly === "1" || req.query.failedOnly === "true"
    const search = (req.query.search as string) || ""

    const where: Record<string, unknown> = {}
    if (failedOnly) where.ok = false
    if (search) {
      where.OR = [
        { to: { contains: search, mode: "insensitive" } },
        { subject: { contains: search, mode: "insensitive" } },
      ]
    }

    const [logs, total] = await Promise.all([
      prisma.emailLog.findMany({
        where: where as any,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.emailLog.count({ where: where as any }),
    ])

    res.json({ logs, total, page, limit, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/DELIVERY]", "Email log error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
