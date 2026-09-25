import { Router, Request, Response, NextFunction } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"

const router = Router()

async function requireServiceProvider(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.user) { res.status(401).json({ error: "Authentication required" }); return }
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.userId },
      select: { userTypes: true },
    })
    const types = user?.userTypes ?? []
    if (!types.includes("FUNDI" as any) && !types.includes("SERVICE_PROVIDER" as any)) {
      res.status(403).json({ error: "Only Fundis and Service Providers can manage services" })
      return
    }
    next()
  } catch { res.status(500).json({ error: "Internal server error" }) }
}

router.get("/categories", async (_req: Request, res: Response) => {
  try {
    const categories = await prisma.serviceCategory.findMany({
      orderBy: { name: "asc" },
      include: {
        children: { orderBy: { name: "asc" } },
        _count: { select: { serviceListings: { where: { moderationStatus: "APPROVED", status: "ACTIVE" } } } },
      },
    })

    const rootCategories = categories.filter((c) => !c.parentId)

    res.json({ categories: rootCategories })
  } catch (error) {
    console.error("[SERVICES]", "Categories list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/", async (req: Request, res: Response) => {
  try {
    const { searchParams } = new URL(req.url, `http://${req.headers.host}`)
    const search = searchParams.get("search") || ""
    const category = searchParams.get("category") || ""
    const city = searchParams.get("city") || ""
    const page = Math.max(1, parseInt(searchParams.get("page") || "1"))
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "20")))
    const sort = searchParams.get("sort") || "createdAt"
    const order = (searchParams.get("order") || "desc").toLowerCase()

    const where: Record<string, unknown> = {
      moderationStatus: "APPROVED",
      status: "ACTIVE",
    }

    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
      ]
    }
    if (city) where.city = { equals: city, mode: "insensitive" }
    const userType = searchParams.get("type") || ""
    if (userType === "FUNDI" || userType === "SERVICE_PROVIDER") {
      where.user = { userTypes: { has: userType } }
    }
    if (category) {
      where.category = {
        OR: [
          { slug: category },
          { id: category },
        ],
      }
    }

    const allowedSort = ["createdAt", "price", "viewCount"]
    const allowedOrder = ["asc", "desc"]
    const orderBy = allowedSort.includes(sort) && allowedOrder.includes(order)
      ? { [sort]: order }
      : { createdAt: "desc" }

    const [services, total] = await Promise.all([
      prisma.serviceListing.findMany({
        where: where as any,
        orderBy: orderBy as any,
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
          tags: true,
          viewCount: true,
          createdAt: true,
          user: {
            select: {
              firstName: true,
              lastName: true,
              companyName: true,
              businessLogo: true,
            },
          },
          category: {
            select: {
              id: true,
              name: true,
              slug: true,
              icon: true,
            },
          },
        },
      }),
      prisma.serviceListing.count({ where: where as any }),
    ])

    res.json({
      services,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    })
  } catch (error) {
    console.error("[SERVICES]", "Services list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", async (req: Request, res: Response) => {
  try {
    const service = await prisma.serviceListing.findUnique({
      where: { id: String(req.params.id) },
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            companyName: true,
            phone: true,
            email: true,
            businessLogo: true,
            specialties: true,
          },
        },
        category: {
          select: {
            id: true,
            name: true,
            slug: true,
            icon: true,
          },
        },
      },
    })

    if (!service || service.moderationStatus !== "APPROVED" || service.status !== "ACTIVE") {
      res.status(404).json({ error: "Service listing not found" })
      return
    }

    // Fire-and-forget: response doesn't include viewCount, so don't block
    // the read on a write + WAL flush. Rating agg is still awaited.
    prisma.serviceListing.update({
      where: { id: service.id },
      data: { viewCount: { increment: 1 } },
    }).catch(() => {})

    const ratingAgg = await prisma.review.aggregate({
      where: {
        targetType: "USER",
        targetId: service.user.id,
      },
      _avg: { rating: true },
      _count: { rating: true },
    })

    res.json({
      service: {
        ...service,
        avgRating: ratingAgg._avg.rating ? Number(ratingAgg._avg.rating.toFixed(1)) : null,
        reviewCount: ratingAgg._count.rating,
      },
    })
  } catch (error) {
    console.error("[SERVICES]", "Service detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/create", authenticate, requireServiceProvider, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.userId
    const { categoryId, title, description, price, currency, pricePeriod, location, city, region, images, tags } = req.body

    if (!categoryId || !title || !description) {
      res.status(400).json({ error: "categoryId, title, and description are required" })
      return
    }

    const category = await prisma.serviceCategory.findUnique({ where: { id: String(categoryId) }, select: { id: true } })
    if (!category) {
      res.status(400).json({ error: "Invalid categoryId" })
      return
    }

    // Phase 3 (2026-09): KYC verification is the only gate (mirrors listings).
    const provider = await prisma.user.findUnique({
      where: { id: userId },
      select: { kycStatus: true },
    })
    if (!provider || provider.kycStatus !== "VERIFIED") {
      res.status(403).json({ error: "ID verification must be approved before posting services", code: "KYC_REQUIRED" })
      return
    }

    const service = await prisma.serviceListing.create({
      data: {
        userId,
        categoryId,
        title,
        description,
        price: price ? parseFloat(price) : undefined,
        currency: currency || "KES",
        pricePeriod: pricePeriod || "TOTAL",
        location,
        city,
        region,
        images: images || [],
        tags: tags || [],
        status: "ACTIVE",
        moderationStatus: "APPROVED",
        reviewedAt: new Date(),
      },
    })

    res.status(201).json({ service })
  } catch (error) {
    console.error("[SERVICES]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", authenticate, requireServiceProvider, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.userId
    const serviceId = String(req.params.id)

    const existing = await prisma.serviceListing.findUnique({ where: { id: serviceId } })
    if (!existing) {
      res.status(404).json({ error: "Service listing not found" })
      return
    }
    if (existing.userId !== userId) {
      res.status(403).json({ error: "Not authorized to edit this service" })
      return
    }

    const { categoryId, title, description, price, currency, pricePeriod, location, city, region, images, tags } = req.body

    const data: Record<string, unknown> = {}
    if (categoryId !== undefined) data.categoryId = categoryId
    if (title !== undefined) data.title = title
    if (description !== undefined) data.description = description
    if (price !== undefined) data.price = parseFloat(price)
    if (currency !== undefined) data.currency = currency
    if (pricePeriod !== undefined) data.pricePeriod = pricePeriod
    if (location !== undefined) data.location = location
    if (city !== undefined) data.city = city
    if (region !== undefined) data.region = region
    if (images !== undefined) data.images = images
    if (tags !== undefined) data.tags = tags

    // Edits stay live: do not reset moderationStatus to PENDING_REVIEW.
    // Admins can still REJECT/takedown via PATCH /api/admin/services/:id/moderate.
    const service = await prisma.serviceListing.update({
      where: { id: serviceId },
      data,
    })

    res.json({ service })
  } catch (error) {
    console.error("[SERVICES]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", authenticate, requireServiceProvider, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.userId
    const serviceId = String(req.params.id)

    const existing = await prisma.serviceListing.findUnique({ where: { id: serviceId } })
    if (!existing) {
      res.status(404).json({ error: "Service listing not found" })
      return
    }
    if (existing.userId !== userId) {
      res.status(403).json({ error: "Not authorized to delete this service" })
      return
    }

    await prisma.serviceListing.delete({ where: { id: serviceId } })

    res.json({ success: true })
  } catch (error) {
    console.error("[SERVICES]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
