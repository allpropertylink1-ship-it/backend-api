import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { authenticate, requireRole } from "../../middleware/auth"

const router = Router()

router.get("/", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const status = (req.query.status as string) || ""
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))

    const where: Record<string, unknown> = {}
    if (status) where.status = status

    const [inquiries, total] = await Promise.all([
      prisma.inquiry.findMany({
        where: where as any, orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit,
        select: { id: true, name: true, email: true, phone: true, message: true, status: true, respondedAt: true, responseMessage: true, responseType: true, createdAt: true, property: { select: { id: true, title: true, slug: true } }, user: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true } } },
      }),
      prisma.inquiry.count({ where: where as any }),
    ])

    res.json({ inquiries, pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } })
  } catch (error) {
    console.error("[ADMIN/INQUIRIES]", "Admin inquiries list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const data: Record<string, unknown> = {}
    if (req.body.status) data.status = req.body.status
    if (req.body.responseMessage) { data.responseMessage = req.body.responseMessage; data.respondedAt = new Date(); data.responseType = req.body.responseType || "EMAIL"; if (!req.body.status) data.status = "RESPONDED" }
    await prisma.inquiry.update({ where: { id: String(req.params.id) }, data })
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/INQUIRIES]", "Admin inquiry update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
