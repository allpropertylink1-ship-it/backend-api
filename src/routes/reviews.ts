import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"

const router = Router()

const VALID_TARGET_TYPES = ["PROPERTY", "SERVICE_LISTING"]

router.post("/", authenticate, async (req: Request, res: Response) => {
  try {
    const { targetType, targetId, rating, comment } = req.body

    if (!targetType || !targetId || !rating) {
      res.status(400).json({ error: "targetType, targetId, and rating are required" })
      return
    }

    if (!VALID_TARGET_TYPES.includes(targetType)) {
      res.status(400).json({ error: "targetType must be PROPERTY or SERVICE_LISTING" })
      return
    }

    const ratingNum = Number(rating)
    if (!Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      res.status(400).json({ error: "rating must be an integer between 1 and 5" })
      return
    }

    const userId = req.user!.userId

    const existing = await prisma.review.findFirst({
      where: { userId, targetType, targetId },
    })
    if (existing) {
      res.status(409).json({ error: "You have already reviewed this item" })
      return
    }

    const review = await prisma.review.create({
      data: {
        userId,
        targetType,
        targetId,
        rating: ratingNum,
        comment: comment || undefined,
      },
    })

    const reviewWithUser = await prisma.review.findUnique({
      where: { id: review.id },
      select: {
        id: true,
        rating: true,
        comment: true,
        createdAt: true,
        user: {
          select: {
            firstName: true,
            lastName: true,
          },
        },
      },
    })

    res.status(201).json({ review: reviewWithUser })
  } catch (error) {
    console.error("[REVIEWS]", "Create review error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:targetType/:targetId", async (req: Request, res: Response) => {
  try {
    const targetType = String(req.params.targetType)
    const targetId = String(req.params.targetId)

    if (!VALID_TARGET_TYPES.includes(targetType)) {
      res.status(400).json({ error: "Invalid target type" })
      return
    }

    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20))

    const where = { targetType, targetId }

    const [reviews, total] = await Promise.all([
      prisma.review.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          rating: true,
          comment: true,
          createdAt: true,
          user: {
            select: {
              firstName: true,
              lastName: true,
            },
          },
        },
      }),
      prisma.review.count({ where }),
    ])

    res.json({ reviews, total })
  } catch (error) {
    console.error("[REVIEWS]", "List reviews error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
