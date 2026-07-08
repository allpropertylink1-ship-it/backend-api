import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"

const router = Router()

router.get("/", authenticate, async (req: Request, res: Response) => {
  try {
    const favorites = await prisma.favorite.findMany({
      where: { userId: req.user!.userId },
      orderBy: { createdAt: "desc" },
      include: {
        property: {
          select: {
            id: true, slug: true, title: true, price: true, currency: true,
            propertyType: true, city: true, region: true, bedrooms: true,
            bathrooms: true, area: true, images: true, createdAt: true,
          },
        },
      },
    })
    res.json({ favorites })
  } catch (error) {
    console.error("[FAVORITES]", "Favorites list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/", authenticate, async (req: Request, res: Response) => {
  try {
    const { propertyId } = req.body
    if (!propertyId) {
      res.status(400).json({ error: "propertyId required" })
      return
    }

    const existing = await prisma.favorite.findUnique({
      where: { userId_propertyId: { userId: req.user!.userId, propertyId } },
    })
    if (existing) {
      res.json({ favorite: existing })
      return
    }

    const favorite = await prisma.favorite.create({
      data: { userId: req.user!.userId, propertyId },
    })
    res.status(201).json({ favorite })
  } catch (error) {
    console.error("[FAVORITES]", "Favorite add error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:propertyId", authenticate, async (req: Request, res: Response) => {
  try {
    await prisma.favorite.deleteMany({
      where: { userId: req.user!.userId, propertyId: String(req.params.propertyId) },
    })
    res.json({ success: true })
  } catch (error) {
    console.error("[FAVORITES]", "Favorite remove error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
