import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"

const router = Router()

router.get("/", async (req: Request, res: Response) => {
  try {
    const { searchParams } = new URL(req.url, `http://${req.headers.host}`)
    const search = searchParams.get("search") || ""
    const type = searchParams.get("type") || ""
    const city = searchParams.get("city") || ""
    const minPrice = searchParams.get("minPrice") || ""
    const maxPrice = searchParams.get("maxPrice") || ""
    const bedrooms = searchParams.get("bedrooms") || ""
    const page = Math.max(1, parseInt(searchParams.get("page") || "1"))
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "12")))

    const where: Record<string, unknown> = {
      isPublished: true,
      moderationStatus: "APPROVED",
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
    if (city) where.city = city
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
          propertyType: true, status: true, city: true, region: true,
          bedrooms: true, bathrooms: true, area: true, images: true,
          isFeatured: true, createdAt: true,
          agent: { select: { id: true, firstName: true, lastName: true, avatar: true, phone: true } },
        },
      }),
      prisma.property.count({ where: where as any }),
    ])

    const cities = await prisma.property.groupBy({
      by: ["city"],
      where: { isPublished: true, moderationStatus: "APPROVED", deletedAt: null },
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

router.get("/:slug", async (req: Request, res: Response) => {
  try {
    const property = await prisma.property.findUnique({
      where: { slug: String(req.params.slug) },
      include: {
        agent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatar: true, companyName: true } },
      },
    })

    if (!property || property.deletedAt || !property.isPublished || property.moderationStatus !== "APPROVED") {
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
