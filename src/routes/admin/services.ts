import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { invalidateCache } from "../../lib/cache-invalidate"

const router = Router()

router.get("/stats", requireAdmin, requirePermission("services", "read"), async (_req: Request, res: Response) => {
  try {
    const [draft, pendingReview, approved, rejected] = await Promise.all([
      prisma.serviceListing.count({ where: { moderationStatus: "DRAFT" } }),
      prisma.serviceListing.count({ where: { moderationStatus: "PENDING_REVIEW" } }),
      prisma.serviceListing.count({ where: { moderationStatus: "APPROVED" } }),
      prisma.serviceListing.count({ where: { moderationStatus: "REJECTED" } }),
    ])

    res.json({
      draft,
      pendingReview,
      approved,
      rejected,
      total: draft + pendingReview + approved + rejected,
    })
  } catch (error) {
    console.error("[ADMIN/SERVICES]", "Stats error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/", requireAdmin, requirePermission("services", "read"), async (req: Request, res: Response) => {
  try {
    const search = (req.query.search as string) || ""
    const status = (req.query.status as string) || ""
    const moderationStatus = (req.query.moderationStatus as string) || ""
    const category = (req.query.category as string) || ""
    const city = (req.query.city as string) || ""
    const userType = (req.query.userType as string) || ""
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))

    const where: Record<string, unknown> = {}
    const queryStatus = moderationStatus || status
    if (queryStatus) where.moderationStatus = queryStatus
    if (category) where.categoryId = category
    if (city) where.city = { equals: city, mode: "insensitive" }
    if (userType) where.user = { userTypes: { has: userType } }
    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
      ]
    }

    const [services, total] = await Promise.all([
      prisma.serviceListing.findMany({
        where: where as any,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          title: true,
          description: true,
          price: true,
          currency: true,
          pricePeriod: true,
          location: true,
          city: true,
          region: true,
          images: true,
          status: true,
          moderationStatus: true,
          viewCount: true,
          reviewedAt: true,
          reviewedBy: true,
          rejectionReason: true,
          createdAt: true,
          updatedAt: true,
          user: {
            select: {
              firstName: true,
              lastName: true,
              email: true,
              companyName: true,
              userTypes: true,
            },
          },
          category: {
            select: {
              id: true,
              name: true,
              slug: true,
            },
          },
        },
      }),
      prisma.serviceListing.count({ where: where as any }),
    ])

    res.json({
      services,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    })
  } catch (error) {
    console.error("[ADMIN/SERVICES]", "Admin services list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", requireAdmin, requirePermission("services", "read"), async (req: Request, res: Response) => {
  try {
    const service = await prisma.serviceListing.findUnique({
      where: { id: String(req.params.id) },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatar: true, companyName: true, userTypes: true, location: true, city: true } },
        category: { select: { id: true, name: true, slug: true } },
      },
    })
    if (!service) { res.status(404).json({ error: "Service not found" }); return }
    res.json({ service })
  } catch (error) {
    console.error("[ADMIN/SERVICES]", "Service detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id/moderate", requireAdmin, requirePermission("services", "write"), async (req: Request, res: Response) => {
  try {
    const service = await prisma.serviceListing.findUnique({ where: { id: String(req.params.id) } })
    if (!service) {
      res.status(404).json({ error: "Service listing not found" })
      return
    }

    const { moderationStatus, rejectionReason } = req.body
    if (!moderationStatus || !["APPROVED", "REJECTED", "PENDING_REVIEW", "DRAFT"].includes(moderationStatus)) {
      res.status(400).json({ error: "Valid moderationStatus is required (APPROVED, REJECTED, PENDING_REVIEW, DRAFT)" })
      return
    }

    await prisma.serviceListing.update({
      where: { id: String(req.params.id) },
      data: {
        moderationStatus,
        reviewedAt: new Date(),
        reviewedBy: req.adminEmail,
        ...(moderationStatus === "REJECTED" && rejectionReason ? { rejectionReason } : {}),
        ...(moderationStatus === "APPROVED" ? { status: "ACTIVE" } : {}),
      },
    })
    await invalidateCache("services:*")

    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/SERVICES]", "Moderate error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, requirePermission("services", "write"), async (req: Request, res: Response) => {
  try {
    const { images } = req.body
    if (!images || !Array.isArray(images)) {
      res.status(400).json({ error: "images array is required" })
      return
    }
    const service = await prisma.serviceListing.update({
      where: { id: String(req.params.id) },
      data: { images },
    })
    await invalidateCache("services:*")
    res.json({ service })
  } catch (error) {
    console.error("[ADMIN/SERVICES]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/bulk", requireAdmin, requirePermission("services", "write"), async (req: Request, res: Response) => {
  try {
    const { ids, action } = req.body as { ids?: string[]; action?: string }
    if (!ids?.length || !action) { res.status(400).json({ error: "ids and action are required" }); return }

    switch (action) {
      case "approve":
        await prisma.serviceListing.updateMany({ where: { id: { in: ids } }, data: { moderationStatus: "APPROVED", status: "ACTIVE", reviewedAt: new Date() } })
        break
      case "reject":
        await prisma.serviceListing.updateMany({ where: { id: { in: ids } }, data: { moderationStatus: "REJECTED", reviewedAt: new Date() } })
        break
      case "pending":
        await prisma.serviceListing.updateMany({ where: { id: { in: ids } }, data: { moderationStatus: "PENDING_REVIEW", reviewedAt: new Date() } })
        break
      default:
        res.status(400).json({ error: `Unknown action: ${action}` }); return
    }

    await invalidateCache("services:*")

    res.json({ success: true, affected: ids.length })
  } catch (error) {
    console.error("[ADMIN/SERVICES]", "Bulk action error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
