import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { clearMemCache } from "../middleware/cache"

const router = Router()

const VALID_TARGET_TYPES = ["PROPERTY", "SERVICE_LISTING", "USER"]
const COMMENT_MIN = 10
const COMMENT_MAX = 1000

function validateComment(raw: unknown): { ok: true; value: string | undefined } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === "") return { ok: true, value: undefined }
  if (typeof raw !== "string") return { ok: false, error: "comment must be a string" }
  const trimmed = raw.trim()
  if (trimmed.length === 0) return { ok: true, value: undefined }
  if (trimmed.length < COMMENT_MIN) return { ok: false, error: `comment must be at least ${COMMENT_MIN} characters` }
  if (trimmed.length > COMMENT_MAX) return { ok: false, error: `comment must be at most ${COMMENT_MAX} characters` }
  return { ok: true, value: trimmed }
}

function validateRating(raw: unknown): { ok: true; value: number } | { ok: false; error: string } {
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1 || n > 5) return { ok: false, error: "rating must be an integer between 1 and 5" }
  return { ok: true, value: n }
}

/**
 * Only CUSTOMER accounts may write reviews. Sellers (Property Owner, Agent,
 * Fundi, Service Provider) are the review subjects and can never post.
 */
async function getReviewerIfCustomer(userId: string) {
  return prisma.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: { id: true, primaryUserType: true, accountStatus: true },
  })
}

const REVIEW_SELECT = {
  id: true,
  userId: true,
  rating: true,
  comment: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { firstName: true, lastName: true } },
} as const

router.post("/", authenticate, rateLimitMiddleware({ max: 10, windowMs: 60000, name: "review-create" }), async (req: Request, res: Response) => {
  try {
    // Block APL Representatives from leaving reviews
    if (req.user?.authMethod === "agent") {
      res.status(403).json({ error: "APL Representatives cannot leave reviews" })
      return
    }

    const reviewer = await getReviewerIfCustomer(req.user!.userId)
    if (!reviewer) {
      res.status(401).json({ error: "Account not found" })
      return
    }
    if (reviewer.accountStatus !== "ACTIVE") {
      res.status(403).json({ error: "Only active customer accounts can leave reviews" })
      return
    }
    if (reviewer.primaryUserType !== "CUSTOMER") {
      res.status(403).json({ error: "Reviews are left by customers. Seller accounts cannot post reviews." })
      return
    }

    const { targetType, targetId, comment } = req.body

    if (!targetType || !targetId) {
      res.status(400).json({ error: "targetType and targetId are required" })
      return
    }
    if (!VALID_TARGET_TYPES.includes(targetType)) {
      res.status(400).json({ error: "targetType must be PROPERTY, SERVICE_LISTING, or USER" })
      return
    }

    const ratingCheck = validateRating(req.body.rating)
    if (!ratingCheck.ok) {
      res.status(400).json({ error: ratingCheck.error })
      return
    }

    const commentCheck = validateComment(comment)
    if (!commentCheck.ok) {
      res.status(400).json({ error: commentCheck.error })
      return
    }

    // Target validation
    if (targetType === "USER") {
      if (targetId === req.user!.userId) {
        res.status(400).json({ error: "You cannot review yourself" })
        return
      }
      const target = await prisma.user.findFirst({
        where: { id: targetId, deletedAt: null },
        select: { id: true },
      })
      if (!target) {
        res.status(404).json({ error: "Reviewed account not found" })
        return
      }
    }

    const userId = req.user!.userId
    const existing = await prisma.review.findFirst({
      where: { userId, targetType, targetId },
    })
    if (existing) {
      res.status(409).json({ error: "You have already reviewed this seller. Edit your existing review instead." })
      return
    }

    const review = await prisma.review.create({
      data: {
        userId,
        targetType,
        targetId,
        rating: ratingCheck.value,
        comment: commentCheck.value,
      },
    })

    const full = await prisma.review.findUnique({
      where: { id: review.id },
      select: REVIEW_SELECT,
    })

    clearMemCache("reviews")

    res.status(201).json({ review: full })
  } catch (error) {
    console.error("[REVIEWS]", "Create review error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// NOTE: registered before "/:targetType/:targetId" so "user" is not eaten as a type param
router.get("/user/:userId", async (req: Request, res: Response) => {
  try {
    const targetId = String(req.params.userId)
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 10))
    const where = { targetType: "USER", targetId }

    const [reviews, total, agg] = await Promise.all([
      prisma.review.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: REVIEW_SELECT,
      }),
      prisma.review.count({ where }),
      prisma.review.aggregate({
        where,
        _avg: { rating: true },
      }),
    ])

    const distribution = [0, 0, 0, 0, 0]
    if (total > 0 && total <= 500) {
      const grouped = await prisma.review.groupBy({
        by: ["rating"],
        where,
        _count: { rating: true },
      })
      for (const g of grouped) distribution[g.rating - 1] = g._count.rating
    }

    const avg = agg._avg.rating ? Number(agg._avg.rating.toFixed(1)) : null

    res.json({
      reviews,
      total,
      page,
      totalPages: Math.ceil(total / limit),
      avgRating: avg,
      distribution,
    })
  } catch (error) {
    console.error("[REVIEWS]", "User reviews list error:", error instanceof Error ? error.message : error)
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
        select: REVIEW_SELECT,
      }),
      prisma.review.count({ where }),
    ])

    res.json({ reviews, total })
  } catch (error) {
    console.error("[REVIEWS]", "List reviews error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", authenticate, rateLimitMiddleware({ max: 15, windowMs: 60000, name: "review-edit" }), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const existing = await prisma.review.findUnique({ where: { id }, select: { id: true, userId: true } })
    if (!existing) {
      res.status(404).json({ error: "Review not found" })
      return
    }
    if (existing.userId !== req.user!.userId) {
      res.status(403).json({ error: "You can only edit your own reviews" })
      return
    }

    const data: { rating?: number; comment?: string | null; updatedAt: Date } = { updatedAt: new Date() }

    if (req.body.rating !== undefined) {
      const ratingCheck = validateRating(req.body.rating)
      if (!ratingCheck.ok) {
        res.status(400).json({ error: ratingCheck.error })
        return
      }
      data.rating = ratingCheck.value
    }

    if (req.body.comment !== undefined) {
      const commentCheck = validateComment(req.body.comment)
      if (!commentCheck.ok) {
        res.status(400).json({ error: commentCheck.error })
        return
      }
      data.comment = commentCheck.value ?? null
    }

    const updated = await prisma.review.update({
      where: { id },
      data,
      select: REVIEW_SELECT,
    })

    clearMemCache("reviews")

    res.json({ review: updated })
  } catch (error) {
    console.error("[REVIEWS]", "Edit review error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const existing = await prisma.review.findUnique({ where: { id }, select: { id: true, userId: true } })
    if (!existing) {
      res.status(404).json({ error: "Review not found" })
      return
    }
    if (existing.userId !== req.user!.userId) {
      res.status(403).json({ error: "You can only delete your own reviews" })
      return
    }

    await prisma.review.delete({ where: { id } })

    clearMemCache("reviews")

    res.json({ success: true })
  } catch (error) {
    console.error("[REVIEWS]", "Delete review error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
