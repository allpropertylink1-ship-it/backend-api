import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"

const router = Router()

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 60)
}

async function uniqueSlug(base: string): Promise<string> {
  const slug = slugify(base) || "property"
  let candidate = slug
  let n = 2
  while (await prisma.property.findUnique({ where: { slug: candidate } })) {
    candidate = `${slug}-${n}`
    n += 1
  }
  return candidate
}

const PROPERTY_EDITABLE = [
  "title", "description", "price", "currency", "propertyType", "listingPurpose",
  "subType", "address", "city", "region", "bedrooms", "bathrooms", "area",
  "features", "images", "latitude", "longitude",
] as const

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

    const [properties, total] = await Promise.all([
      prisma.property.findMany({
        where: where as any,
        orderBy: { createdAt: "desc" },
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

    const cities = await prisma.property.groupBy({
      by: ["city"],
      where: { deletedAt: null },
      _count: { city: true },
      orderBy: { _count: { city: "desc" } },
    })

    res.json({
      properties,
      total,
      page,
      pageSize: limit,
      totalPages: Math.ceil(total / limit),
      cities: cities.map((c) => ({ city: c.city, count: c._count.city })),
    })
  } catch (error) {
    console.error("[PROPERTIES]", "Properties list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/", authenticate, async (req: Request, res: Response) => {
  try {
    const { title, description, price, currency, propertyType, listingPurpose, address, city, region, bedrooms, bathrooms, area, features, images, latitude, longitude } = req.body

    if (!title || !description || !address || !city || !region || !propertyType) {
      res.status(400).json({ error: "title, description, address, city, region, and propertyType are required" })
      return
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

router.patch("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    const propertyId = String(req.params.id)
    const userId = req.user!.userId

    const existing = await prisma.property.findUnique({ where: { id: propertyId } })
    if (!existing || existing.deletedAt) {
      res.status(404).json({ error: "Property not found" })
      return
    }
    if (existing.agentId !== userId && req.user!.role !== "ADMIN") {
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
    if (data.title !== undefined) {
      const title = data.title as string
      if (title !== existing.title) data.slug = await uniqueSlug(title)
    }
    if (req.user!.role !== "ADMIN") data.moderationStatus = "PENDING_REVIEW"

    if (Object.keys(data).length > 0) {
      await prisma.property.update({ where: { id: propertyId }, data })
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

    const existing = await prisma.property.findUnique({ where: { id: propertyId } })
    if (!existing || existing.deletedAt) {
      res.status(404).json({ error: "Property not found" })
      return
    }
    if (existing.agentId !== userId && req.user!.role !== "ADMIN") {
      res.status(403).json({ error: "Not authorized to delete this property" })
      return
    }

    await prisma.property.update({
      where: { id: propertyId },
      data: { deletedAt: new Date() },
    })

    res.json({ success: true })
  } catch (error) {
    console.error("[PROPERTIES]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:slug", async (req: Request, res: Response) => {
  try {
    const property = await prisma.property.findUnique({
      where: { slug: String(req.params.slug) },
      include: {
        agent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatar: true, companyName: true } },
      },
    })

    if (!property || property.deletedAt) {
      res.status(404).json({ error: "Property not found" })
      return
    }

    await prisma.property.update({
      where: { id: property.id },
      data: { viewCount: { increment: 1 } },
    })

    res.json({ property })
  } catch (error) {
    console.error("[PROPERTIES]", "Property detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
