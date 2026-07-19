import { Router, Request, Response } from "express"
import { Prisma } from "@prisma/client"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { createNotification } from "../../services/notification"

const router = Router()

router.get("/", requireAdmin, requirePermission("properties", "read"), async (req: Request, res: Response) => {
  try {
    const search = (req.query.search as string) || ""
    const status = (req.query.status as string) || ""
    const type = (req.query.type as string) || ""
    const listingPurpose = (req.query.listingPurpose as string) || ""
    const city = (req.query.city as string) || ""
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20))

    const where: Record<string, unknown> = { deletedAt: null }
    if (search) where.OR = [{ title: { contains: search, mode: "insensitive" } }, { description: { contains: search, mode: "insensitive" } }, { address: { contains: search, mode: "insensitive" } }]
    if (status) where.moderationStatus = status
    if (type) where.propertyType = type
    if (listingPurpose) where.listingPurpose = listingPurpose
    if (city) where.city = city

    const [properties, total, cities] = await Promise.all([
      prisma.property.findMany({
        where: where as any, orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit,
        select: { id: true, slug: true, title: true, price: true, currency: true, propertyType: true, listingPurpose: true, status: true, moderationStatus: true, city: true, region: true, country: true, bedrooms: true, bathrooms: true, area: true, isPublished: true, isFeatured: true, viewCount: true, createdAt: true, updatedAt: true, publishedAt: true, images: true, agent: { select: { id: true, firstName: true, lastName: true, email: true, avatar: true } } },
      }),
      prisma.property.count({ where: where as any }),
      prisma.property.findMany({ where: { deletedAt: null }, select: { city: true }, distinct: ["city"], orderBy: { city: "asc" } }),
    ])

    res.json({ properties, cities: cities.map((c) => c.city).filter(Boolean), pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Admin properties list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", requireAdmin, requirePermission("properties", "read"), async (req: Request, res: Response) => {
  try {
    const property = await prisma.property.findUnique({
      where: { id: String(req.params.id) },
      include: {
        agent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatar: true, companyName: true } },
      },
    })
    if (!property) { res.status(404).json({ error: "Property not found" }); return }
    res.json({ property })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Property detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, requirePermission("properties", "write"), async (req: Request, res: Response) => {
  try {
    const property = await prisma.property.findUnique({ where: { id: String(req.params.id) } })
    if (!property) { res.status(404).json({ error: "Property not found" }); return }

    const data: Record<string, unknown> = {}
    if (req.body.moderationStatus) {
      data.moderationStatus = req.body.moderationStatus
      data.reviewedAt = new Date()
      data.reviewedBy = req.adminId
      if (req.body.moderationStatus === "APPROVED") { data.isPublished = true; data.publishedAt = property.publishedAt || new Date() }
    }
    if (req.body.rejectionReason) data.rejectionReason = req.body.rejectionReason
    if (typeof req.body.isPublished === "boolean") data.isPublished = req.body.isPublished
    if (typeof req.body.isFeatured === "boolean") { data.isFeatured = req.body.isFeatured; data.featuredUntil = req.body.isFeatured ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) : null }

    await prisma.property.update({ where: { id: String(req.params.id) }, data })

    if (property.agentId && req.body.moderationStatus === "APPROVED") {
      const owner = await prisma.user.findUnique({
        where: { id: property.agentId },
        select: { aplAgentId: true },
      })
      if (owner?.aplAgentId) {
        const existing = await prisma.commission.findFirst({
          where: { propertyId: property.id, aplAgentId: owner.aplAgentId },
        })
        if (!existing) {
          const agent = await prisma.aplAgent.findUnique({
            where: { id: owner.aplAgentId },
            select: { commissionRate: true, commissionType: true, commissionCap: true },
          })
          let amount = new Prisma.Decimal(0)
          if (agent) {
            const price = new Prisma.Decimal(Number(property.price))
            if (agent.commissionType === "PERCENTAGE") {
              amount = price.mul(agent.commissionRate).div(100)
            } else {
              amount = new Prisma.Decimal(Number(agent.commissionRate))
            }
            if (agent.commissionCap && amount.greaterThan(agent.commissionCap)) {
              amount = new Prisma.Decimal(Number(agent.commissionCap))
            }
          }
          await prisma.commission.create({
            data: {
              aplAgentId: owner.aplAgentId,
              propertyId: property.id,
              userId: property.agentId,
              amount,
              currency: property.currency || "KES",
            },
          })
        }
      }
      await createNotification({ userId: property.agentId, title: "Property Approved", message: `Your listing "${property.title}" has been approved and published.`, type: "LISTING_APPROVED", link: "/dashboard/listings" })
    }
    if (property.agentId && req.body.moderationStatus === "REJECTED") {
      await createNotification({ userId: property.agentId, title: "Property Rejected", message: `Your listing "${property.title}" was rejected. Reason: ${req.body.rejectionReason || "N/A"}`, type: "LISTING_REJECTED", link: "/dashboard/listings" })
    }

    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Admin property update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/bulk", requireAdmin, requirePermission("properties", "write"), async (req: Request, res: Response) => {
  try {
    const { ids, action } = req.body as { ids?: string[]; action?: string }
    if (!ids?.length || !action) { res.status(400).json({ error: "ids and action are required" }); return }

    switch (action) {
      case "delete":
        await prisma.property.updateMany({ where: { id: { in: ids }, deletedAt: null }, data: { deletedAt: new Date() } })
        break
      case "approve":
        await prisma.property.updateMany({ where: { id: { in: ids } }, data: { moderationStatus: "APPROVED", isPublished: true, reviewedAt: new Date() } })
        break
      case "reject":
        await prisma.property.updateMany({ where: { id: { in: ids } }, data: { moderationStatus: "REJECTED", reviewedAt: new Date() } })
        break
      case "publish":
        await prisma.property.updateMany({ where: { id: { in: ids } }, data: { isPublished: true } })
        break
      case "unpublish":
        await prisma.property.updateMany({ where: { id: { in: ids } }, data: { isPublished: false } })
        break
      default:
        res.status(400).json({ error: `Unknown action: ${action}` }); return
    }

    res.json({ success: true, affected: ids.length })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Bulk action error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
