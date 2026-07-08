import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { authenticate, requireRole } from "../../middleware/auth"

const router = Router()

router.get("/", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const search = (req.query.search as string) || ""
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50))
    const where: Record<string, unknown> = { OR: [{ isAgent: true }, { role: "AGENT" }], deletedAt: null }
    if (search) where.AND = [{ OR: [{ firstName: { contains: search, mode: "insensitive" } }, { lastName: { contains: search, mode: "insensitive" } }, { email: { contains: search, mode: "insensitive" } }, { companyName: { contains: search, mode: "insensitive" } }, { agencyName: { contains: search, mode: "insensitive" } }] }]

    const [agents, total] = await Promise.all([
      prisma.user.findMany({
        where: where as any, orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit,
        select: { id: true, firstName: true, lastName: true, email: true, phone: true, role: true, accountStatus: true, kycStatus: true, isAgent: true, companyName: true, agencyName: true, agentLicense: true, category: true, specialties: true, location: true, city: true, avatar: true, createdAt: true, approvedAt: true, lastLogin: true, _count: { select: { properties: true } } },
      }),
      prisma.user.count({ where: where as any }),
    ])
    res.json({ agents, total, page, totalPages: Math.ceil(total / limit) })
  } catch (error) {
    console.error("[ADMIN/AGENTS]", "Agents list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", authenticate, requireRole("ADMIN"), async (req: Request, res: Response) => {
  try {
    const validStatuses = ["ACTIVE", "SUSPENDED", "PENDING_APPROVAL", "REJECTED"]
    if (!req.body.accountStatus || !validStatuses.includes(req.body.accountStatus)) {
      res.status(400).json({ error: "Invalid status" }); return
    }
    await prisma.user.update({
      where: { id: String(req.params.id) },
      data: { accountStatus: req.body.accountStatus, lockedUntil: req.body.accountStatus === "SUSPENDED" ? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000) : null },
    })
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/AGENTS]", "Agent update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
