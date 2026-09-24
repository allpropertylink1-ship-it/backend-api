import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { createNotification } from "../../services/notification"
import { invalidateCache } from "../../lib/cache-invalidate"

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
    if (city) where.city = { equals: city, mode: "insensitive" }

    const [properties, total, cities] = await Promise.all([
      prisma.property.findMany({
        where: where as any, orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit,
        select: { id: true, slug: true, title: true, description: true, price: true, currency: true, pricePeriod: true, propertyType: true, listingPurpose: true, subType: true, status: true, moderationStatus: true, address: true, city: true, region: true, country: true, bedrooms: true, bathrooms: true, area: true, plotSize: true, plotSizeUnit: true, features: true, isPublished: true, isFeatured: true, viewCount: true, createdAt: true, updatedAt: true, publishedAt: true, images: true, coverImage: true, agent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatar: true } } },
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
    if (Array.isArray(req.body.images)) {
      if (req.body.images.length > 10) { res.status(400).json({ error: "Maximum 10 images allowed" }); return }
      data.images = req.body.images
    }
    if (typeof req.body.coverImage === "string" && req.body.coverImage.trim().length > 0) {
      data.coverImage = req.body.coverImage.trim()
    }
    if (data.coverImage && data.images && Array.isArray(data.images) && !(data.images as string[]).includes(data.coverImage as string)) {
      res.status(400).json({ error: "Cover photo must be one of the uploaded images" }); return
    }
    if (data.coverImage && !data.images) {
      const effectiveImages = (property.images as unknown as string[]) || []
      if (!effectiveImages.includes(data.coverImage as string)) {
        res.status(400).json({ error: "Cover photo must be one of the uploaded images" }); return
      }
    }

    await prisma.property.update({ where: { id: String(req.params.id) }, data })
    await invalidateCache("properties:*")

    if (property.agentId && req.body.moderationStatus === "APPROVED") {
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

    await invalidateCache("properties:*")

    res.json({ success: true, affected: ids.length })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Bulk action error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
