import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { Prisma } from "@prisma/client"
import { authenticate } from "../middleware/auth"
import { rejectRep, requireUserTypes } from "../middleware/persona"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { uniqueSlug } from "../lib/slug"
import { SUB_TYPES } from "../lib/validations"

const router = Router()

const PROPERTY_EDITABLE = [
  "title", "description", "price", "currency", "propertyType", "listingPurpose",
  "subType", "address", "city", "region", "bedrooms", "bathrooms", "area",
  "features", "images", "latitude", "longitude",
] as const

const EDITABLE_SNAPSHOT = [...PROPERTY_EDITABLE, "slug"] as const

function editableSnapshot(property: Record<string, unknown>): Record<string, unknown> {
  const snap: Record<string, unknown> = {}
  for (const key of EDITABLE_SNAPSHOT) {
    if (property[key] !== undefined) snap[key] = property[key]
  }
  return snap
}

router.get("/", async (req: Request, res: Response) => {
  try {
    const { searchParams } = new URL(req.url, `http://${req.headers.host}`)
    const search = searchParams.get("search") || ""
    const type = searchParams.get("type") || ""
    const purpose = searchParams.get("purpose") || ""
    const city = searchParams.get("city") || ""
    const agentId = searchParams.get("agentId") || ""
    const minPrice = searchParams.get("minPrice") || ""
    const maxPrice = searchParams.get("maxPrice") || ""
    const bedrooms = searchParams.get("bedrooms") || ""
    const page = Math.max(1, parseInt(searchParams.get("page") || "1"))
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "12")))
    const sort = searchParams.get("sort") || "createdAt"
    const order = (searchParams.get("order") || "desc").toLowerCase()

    const where: Record<string, unknown> = {
      deletedAt: null,
    }

    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { city: { contains: search, mode: "insensitive" } },
        { region: { contains: search, mode: "insensitive" } },
      ]
    }
    if (type) where.propertyType = type
    if (purpose) where.listingPurpose = purpose
    if (city) where.city = { equals: city, mode: "insensitive" }
    if (agentId) where.agentId = agentId
    if (bedrooms) where.bedrooms = { gte: parseInt(bedrooms) }
    if (minPrice || maxPrice) {
      const priceFilter: Record<string, number> = {}
      if (minPrice) priceFilter.gte = parseFloat(minPrice)
      if (maxPrice) priceFilter.lte = parseFloat(maxPrice)
      where.price = priceFilter
    }

    const allowedSort = ["createdAt", "price", "viewCount"]
    const allowedOrder = ["asc", "desc"]
    const orderBy = allowedSort.includes(sort) && allowedOrder.includes(order)
      ? { [sort]: order }
      : { createdAt: "desc" }

    const [properties, total] = await Promise.all([
      prisma.property.findMany({
        where: where as any,
        orderBy: orderBy as any,
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, slug: true, title: true, price: true, currency: true,
          propertyType: true, listingPurpose: true, status: true, city: true, region: true,
          bedrooms: true, bathrooms: true, area: true, images: true,
          isFeatured: true, createdAt: true,
          agent: { select: { id: true, firstName: true, lastName: true, avatar: true, phone: true } },
        },
      }),
      prisma.property.count({ where: where as any }),
    ])

    res.json({
      properties,
      total,
      page,
      pageSize: limit,
      totalPages: Math.ceil(total / limit),
    })
  } catch (error) {
    console.error("[PROPERTIES]", "Properties list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/", authenticate, rejectRep, requireUserTypes("PROPERTY_OWNER", "AGENT"), async (req: Request, res: Response) => {
  try {
    const { title, description, price, currency, propertyType, listingPurpose, subType, address, city, region, bedrooms, bathrooms, area, features, images, latitude, longitude } = req.body

    if (!title || !description || !address || !city || !region || !propertyType) {
      res.status(400).json({ error: "title, description, address, city, region, and propertyType are required" })
      return
    }
    if (subType) {
      const allowed = (SUB_TYPES[propertyType] || []).map((s) => s.value)
      if (!allowed.includes(subType)) {
        res.status(400).json({ error: `Invalid subType for ${propertyType}` })
        return
      }
    }

    const property = await prisma.property.create({
      data: {
        slug: await uniqueSlug(title),
        title,
        description,
        price: price != null ? parseFloat(price) : undefined,
        currency: currency || "KES",
        propertyType,
        listingPurpose: listingPurpose || undefined,
        subType: subType || undefined,
        address,
        city,
        region,
        bedrooms: bedrooms != null ? parseInt(bedrooms) : undefined,
        bathrooms: bathrooms != null ? parseInt(bathrooms) : undefined,
        area: area != null ? parseInt(area) : undefined,
        features: Array.isArray(features) ? features : [],
        images: Array.isArray(images) ? images : [],
        latitude: latitude != null ? parseFloat(latitude) : undefined,
        longitude: longitude != null ? parseFloat(longitude) : undefined,
        agentId: req.user!.userId,
        moderationStatus: "PENDING_REVIEW",
      },
    })

    res.status(201).json({ property })
  } catch (error) {
    console.error("[PROPERTIES]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", authenticate, rateLimitMiddleware({ max: 40, windowMs: 60 * 60 * 1000, name: "property-edit" }), async (req: Request, res: Response) => {
  try {
    const propertyId = String(req.params.id)
    const userId = req.user!.userId

    const existing = await prisma.property.findUnique({
      where: { id: propertyId },
      include: { agent: { select: { id: true, aplAgentId: true } } },
    })
    if (!existing || existing.deletedAt) {
      res.status(404).json({ error: "Property not found" })
      return
    }

    const isAdmin = req.user!.role === "ADMIN"
    const isOwner = existing.agentId === userId
    const isRep = !isOwner && !isAdmin && req.user!.aplAgentId != null && existing.agent?.aplAgentId === req.user!.aplAgentId
    if (!isOwner && !isAdmin && !isRep) {
      res.status(403).json({ error: "Not authorized to edit this property" })
      return
    }

    const data: Record<string, unknown> = {}
    for (const key of PROPERTY_EDITABLE) {
      if (req.body[key] !== undefined) data[key] = req.body[key]
    }
    if (data.price !== undefined) data.price = parseFloat(data.price as string)
    if (data.bedrooms !== undefined) data.bedrooms = parseInt(data.bedrooms as string)
    if (data.bathrooms !== undefined) data.bathrooms = parseInt(data.bathrooms as string)
    if (data.area !== undefined) data.area = parseInt(data.area as string)
    if (data.latitude !== undefined) data.latitude = parseFloat(data.latitude as string)
    if (data.longitude !== undefined) data.longitude = parseFloat(data.longitude as string)
    // Representative edits are SEO-driven: never change the slug (old URLs must keep resolving).
    if (data.title !== undefined && !isRep) {
      const title = data.title as string
      if (title !== existing.title) data.slug = await uniqueSlug(title)
    }
    if (!isAdmin) data.moderationStatus = "PENDING_REVIEW"

    const oldSnapshot = editableSnapshot(existing as unknown as Record<string, unknown>)
    let updated: { [key: string]: unknown } | null = null
    if (Object.keys(data).length > 0) {
      updated = await prisma.property.update({ where: { id: propertyId }, data })
    }

    if (isRep) {
      try {
        const newSnapshot = updated ? editableSnapshot(updated as unknown as Record<string, unknown>) : oldSnapshot
        await prisma.auditLog.create({
          data: {
            action: "PROPERTY_REP_EDIT",
            entityType: "PROPERTY",
            entityId: propertyId,
            oldData: oldSnapshot as unknown as Prisma.InputJsonValue,
            newData: newSnapshot as unknown as Prisma.InputJsonValue,
            ipAddress: req.ip || null,
            userId: req.user!.userId,
          },
        })
        if (existing.agentId) {
          await prisma.notification.create({
            data: {
              userId: existing.agentId,
              type: "SYSTEM",
              title: "Listing updated by your representative",
              message: `Your All Property Link representative updated "${existing.title}".`,
              link: `/properties/${(existing.city || "unknown").toLowerCase()}/${existing.slug}`,
            },
          })
        }
      } catch (error) {
        console.error("[PROPERTIES]", "Rep edit audit/notification error:", error instanceof Error ? error.message : error)
      }
    }

    res.json({ success: true })
  } catch (error) {
    console.error("[PROPERTIES]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    const propertyId = String(req.params.id)
    const userId = req.user!.userId

    const existing = await prisma.property.findUnique({
      where: { id: propertyId },
      include: { agent: { select: { id: true, aplAgentId: true } } },
    })
    if (!existing || existing.deletedAt) {
      res.status(404).json({ error: "Property not found" })
      return
    }
    const isOwner = existing.agentId === userId
    const isAdmin = req.user!.role === "ADMIN"
    const isRep = !isOwner && !isAdmin && req.user!.aplAgentId != null && existing.agent?.aplAgentId === req.user!.aplAgentId
    if (!isOwner && !isAdmin && !isRep) {
      res.status(403).json({ error: "Not authorized to delete this property" })
      return
    }

    await prisma.property.update({
      where: { id: propertyId },
      data: { deletedAt: new Date() },
    })

    if (isRep) {
      try {
        await prisma.auditLog.create({
          data: {
            action: "PROPERTY_REP_DELETE",
            entityType: "PROPERTY",
            entityId: propertyId,
            oldData: { title: existing.title } as unknown as Prisma.InputJsonValue,
            ipAddress: req.ip || null,
            userId: req.user!.userId,
          },
        })
        if (existing.agentId) {
          await prisma.notification.create({
            data: {
              userId: existing.agentId,
              type: "SYSTEM",
              title: "Listing deleted by your representative",
              message: `Your All Property Link representative deleted "${existing.title}".`,
              link: "/dashboard/listings",
            },
          })
        }
      } catch (error) {
        console.error("[PROPERTIES]", "Rep delete audit/notification error:", error instanceof Error ? error.message : error)
      }
    }

    res.json({ success: true })
  } catch (error) {
    console.error("[PROPERTIES]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// Dedicated cities endpoint (cached 120s by the /api/properties cache
// middleware under its own URL key). Previously every list request paid
// for a full-table groupBy just to harvest this sidecar — MUST stay
// registered BEFORE "/:slug" below or the slug route swallows it.
router.get("/cities", async (_req: Request, res: Response) => {
  try {
    const cities = await prisma.property.groupBy({
      by: ["city"],
      where: { deletedAt: null },
      _count: { city: true },
      orderBy: { _count: { city: "desc" } },
    })
    res.json({ cities: cities.map((c) => ({ city: c.city, count: c._count.city })) })
  } catch (error) {
    console.error("[PROPERTIES]", "Cities error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:slug", async (req: Request, res: Response) => {
  try {
    const property = await prisma.property.findUnique({
      where: { slug: String(req.params.slug) },
      include: {
        agent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatar: true, companyName: true, userTypes: true, primaryUserType: true } },
      },
    })

    if (!property || property.deletedAt) {
      res.status(404).json({ error: "Property not found" })
      return
    }

    // Fire-and-forget: response doesn't include the count, so don't block
    // the read (or the edge cache) on a write + WAL flush.
    prisma.property.update({
      where: { id: property.id },
      data: { viewCount: { increment: 1 } },
    }).catch(() => {})

    res.json({ property })
  } catch (error) {
    console.error("[PROPERTIES]", "Property detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
