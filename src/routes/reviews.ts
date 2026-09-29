import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { clearMemCache } from "../middleware/cache"

const router = Router()

const VALID_TARGET_TYPES = ["PROPERTY", "SERVICE_LISTING", "USER"]
const COMMENT_MIN = 10
const COMMENT_MAX = 1000
const RESPONSE_MIN = 2
const RESPONSE_MAX = 1000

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

function validateResponseComment(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== "string") return { ok: false, error: "response must be a string" }
  const trimmed = raw.trim()
  if (trimmed.length < RESPONSE_MIN) return { ok: false, error: `response must be at least ${RESPONSE_MIN} characters` }
  if (trimmed.length > RESPONSE_MAX) return { ok: false, error: `response must be at most ${RESPONSE_MAX} characters` }
  return { ok: true, value: trimmed }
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

const RESPONSE_SELECT = {
  id: true,
  comment: true,
  createdAt: true,
  updatedAt: true,
  responderId: true,
  responder: { select: { firstName: true, lastName: true } },
} as const

const REVIEW_SELECT = {
  id: true,
  userId: true,
  targetType: true,
  targetId: true,
  rating: true,
  comment: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  user: { select: { firstName: true, lastName: true } },
  response: { select: RESPONSE_SELECT },
} as const

type ReviewWithResponse = {
  id: string
  userId: string
  targetType: string
  targetId: string
  rating: number
  comment: string | null
  createdAt: Date
  updatedAt: Date | null
  deletedAt: Date | null
  user: { firstName: string; lastName: string }
  response: {
    id: string
    comment: string
    createdAt: Date
    updatedAt: Date | null
    responderId: string
    responder: { firstName: string; lastName: string }
  } | null
}

/**
 * Shape a review for public/inbox consumption.
 * - Live review → as-is.
 * - Soft-deleted review WITH a response → ghost placeholder that preserves
 *   the response thread ("Original review no longer available").
 * - Soft-deleted review WITHOUT a response → null (caller drops it; the
 *   state is transient — hard-delete follows on next write path).
 */
function presentReview<T extends ReviewWithResponse>(r: T) {
  if (r.deletedAt) {
    if (!r.response) return null
    return {
      ...r,
      rating: null,
      comment: null,
      deleted: true as const,
      placeholder: "Original review no longer available",
    }
  }
  return { ...r, deleted: false as const }
}

/** True when `userId` owns the review target and may respond. */
async function isTargetOwner(targetType: string, targetId: string, userId: string): Promise<boolean> {
  if (targetType === "USER") return targetId === userId
  if (targetType === "PROPERTY") {
    const p = await prisma.property.findFirst({
      where: { id: targetId },
      select: { agentId: true },
    })
    return p?.agentId === userId
  }
  if (targetType === "SERVICE_LISTING") {
    const s = await prisma.serviceListing.findFirst({
      where: { id: targetId },
      select: { userId: true },
    })
    return s?.userId === userId
  }
  return false
}

async function notifyBestEffort(userId: string, title: string, message: string, link?: string) {
  try {
    await prisma.notification.create({
      data: { userId, title, message, type: "NEW_REVIEW", link },
    })
  } catch {
    // notifications must never break the review write path
  }
}

router.post("/", authenticate, rateLimitMiddleware({ max: 10, windowMs: 60000, name: "review-create" }), async (req: Request, res: Response) => {
  try {
    const reviewer = await getReviewerIfCustomer(req.user!.userId)
    if (!reviewer) {
      res.status(401).json({ error: "Account not found" })
      return
    }
    if (reviewer.accountStatus !== "ACTIVE") {
      res.status(403).json({ error: "Only active customer accounts can leave reviews" })
      return
    }
    if (reviewer.primaryUserType !== "CUSTOMER" && reviewer.primaryUserType !== null) {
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

    // Notify the reviewee (USER targets only — listing owners get moderation mail already)
    if (targetType === "USER") {
      await notifyBestEffort(targetId, "New review received", `A customer rated you ${ratingCheck.value} out of 5.`, "/dashboard/reviews")
    }

    res.status(201).json({ review: full && presentReview(full as unknown as ReviewWithResponse) })
  } catch (error) {
    console.error("[REVIEWS]", "Create review error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// ── Dashboard inboxes (auth; every account type) ────────────────────────────
// Received: reviews ABOUT me (targetType USER, targetId = me). Every seller
// persona (Owner, Agent, Fundi, Provider) lands here; customers with no
// reviews simply get an empty list.
router.get("/inbox/received", authenticate, async (req: Request, res: Response) => {
  try {
    const me = req.user!.userId
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20))
    const where = { targetType: "USER", targetId: me }

    const [rows, total, pending] = await Promise.all([
      prisma.review.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: REVIEW_SELECT,
      }),
      prisma.review.count({ where }),
      prisma.review.count({ where: { ...where, response: { is: null }, deletedAt: null } }),
    ])

    const reviews = (rows as unknown as ReviewWithResponse[])
      .map(presentReview)
      .filter((r): r is NonNullable<typeof r> => r !== null)

    res.json({ reviews, total, page, totalPages: Math.ceil(total / limit), pendingCount: pending })
  } catch (error) {
    console.error("[REVIEWS]", "Received inbox error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// Written: reviews BY me. Customers track seller responses ("feedback on
// their review") here; any account type can delete its own rows.
router.get("/inbox/written", authenticate, async (req: Request, res: Response) => {
  try {
    const me = req.user!.userId
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 20))
    const where = { userId: me }

    const [rows, total] = await Promise.all([
      prisma.review.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: REVIEW_SELECT,
      }),
      prisma.review.count({ where }),
    ])

    const presented = (rows as unknown as ReviewWithResponse[])
      .map(presentReview)
      .filter((r): r is NonNullable<typeof r> => r !== null)

    // Attach seller display names for USER targets
    const sellerIds = [...new Set(presented.filter((r) => r.targetType === "USER").map((r) => r.targetId))]
    const sellers = sellerIds.length
      ? await prisma.user.findMany({
          where: { id: { in: sellerIds } },
          select: { id: true, firstName: true, lastName: true, companyName: true },
        })
      : []
    const sellerMap = new Map(sellers.map((s) => [s.id, s]))

    res.json({
      reviews: presented.map((r) => ({
        ...r,
        targetName:
          r.targetType === "USER"
            ? (() => {
                const s = sellerMap.get(r.targetId)
                return s ? `${s.firstName} ${s.lastName}`.trim() : "Seller"
              })()
            : r.targetType === "PROPERTY"
              ? "Property listing"
              : "Service listing",
      })),
      total,
      page,
      totalPages: Math.ceil(total / limit),
    })
  } catch (error) {
    console.error("[REVIEWS]", "Written inbox error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// NOTE: registered before "/:targetType/:targetId" so "user"/"inbox" are not eaten as type params
router.get("/user/:userId", async (req: Request, res: Response) => {
  try {
    const targetId = String(req.params.userId)
    const page = Math.max(1, parseInt(req.query.page as string) || 1)
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit as string) || 10))
    const where = { targetType: "USER", targetId }

    const [rows, total, liveTotal, agg] = await Promise.all([
      prisma.review.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: REVIEW_SELECT,
      }),
      prisma.review.count({
        where: { ...where, OR: [{ deletedAt: null }, { response: { isNot: null } }] },
      }),
      prisma.review.count({ where: { ...where, deletedAt: null } }),
      prisma.review.aggregate({
        where: { ...where, deletedAt: null },
        _avg: { rating: true },
      }),
    ])

    // Ghost rows (deleted + response) stay visible but leave aggregates.
    const reviews = (rows as unknown as ReviewWithResponse[])
      .map(presentReview)
      .filter((r): r is NonNullable<typeof r> => r !== null)

    const distribution = [0, 0, 0, 0, 0]
    if (liveTotal > 0 && liveTotal <= 2000) {
      const grouped = await prisma.review.groupBy({
        by: ["rating"],
        where: { ...where, deletedAt: null },
        _count: { _all: true },
      })
      for (const g of grouped) distribution[g.rating - 1] = g._count._all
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

    const rows = await prisma.review.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      select: REVIEW_SELECT,
    })

    const reviews = (rows as unknown as ReviewWithResponse[])
      .map(presentReview)
      .filter((r): r is NonNullable<typeof r> => r !== null)
    const total = await prisma.review.count({
      where: { ...where, OR: [{ deletedAt: null }, { response: { isNot: null } }] },
    })

    res.json({ reviews, total })
  } catch (error) {
    console.error("[REVIEWS]", "List reviews error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// ── Seller responses (public, one per review) ───────────────────────────────
router.post("/:id/response", authenticate, rateLimitMiddleware({ max: 15, windowMs: 60000, name: "review-respond" }), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const me = req.user!.userId
    const check = validateResponseComment(req.body.comment)
    if (!check.ok) {
      res.status(400).json({ error: check.error })
      return
    }

    const review = await prisma.review.findUnique({
      where: { id },
      select: { id: true, userId: true, targetType: true, targetId: true, deletedAt: true },
    })
    if (!review) {
      res.status(404).json({ error: "Review not found" })
      return
    }
    if (review.userId === me) {
      res.status(403).json({ error: "You cannot respond to your own review" })
      return
    }
    if (!(await isTargetOwner(review.targetType, review.targetId, me))) {
      res.status(403).json({ error: "Only the reviewed seller can respond" })
      return
    }

    const existingResponse = await prisma.reviewResponse.findUnique({ where: { reviewId: id } })
    if (existingResponse) {
      res.status(409).json({ error: "You have already responded. Edit your response instead." })
      return
    }

    const created = await prisma.reviewResponse.create({
      data: { reviewId: id, responderId: me, comment: check.value },
      select: RESPONSE_SELECT,
    })

    clearMemCache("reviews")
    await notifyBestEffort(review.userId, "Seller responded to your review", created.comment.slice(0, 120), "/dashboard/reviews")

    res.status(201).json({ response: created })
  } catch (error) {
    console.error("[REVIEWS]", "Create response error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id/response", authenticate, rateLimitMiddleware({ max: 15, windowMs: 60000, name: "review-response-edit" }), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const me = req.user!.userId
    const check = validateResponseComment(req.body.comment)
    if (!check.ok) {
      res.status(400).json({ error: check.error })
      return
    }

    const existingResponse = await prisma.reviewResponse.findUnique({
      where: { reviewId: id },
      select: { id: true, responderId: true },
    })
    if (!existingResponse) {
      res.status(404).json({ error: "Response not found" })
      return
    }
    if (existingResponse.responderId !== me) {
      res.status(403).json({ error: "You can only edit your own responses" })
      return
    }

    const updated = await prisma.reviewResponse.update({
      where: { reviewId: id },
      data: { comment: check.value, updatedAt: new Date() },
      select: RESPONSE_SELECT,
    })

    clearMemCache("reviews")
    res.json({ response: updated })
  } catch (error) {
    console.error("[REVIEWS]", "Edit response error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// Deleted responses vanish everywhere (no ghost): the original review + its
// aggregates render exactly as if no response ever existed.
router.delete("/:id/response", authenticate, async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const me = req.user!.userId

    const existingResponse = await prisma.reviewResponse.findUnique({
      where: { reviewId: id },
      select: { id: true, responderId: true },
    })
    if (!existingResponse) {
      res.status(404).json({ error: "Response not found" })
      return
    }
    if (existingResponse.responderId !== me) {
      res.status(403).json({ error: "You can only delete your own responses" })
      return
    }

    await prisma.reviewResponse.delete({ where: { reviewId: id } })

    // A ghost original with no remaining response has no reason to persist.
    await prisma.review.deleteMany({ where: { id, deletedAt: { not: null } } })

    clearMemCache("reviews")
    res.json({ success: true })
  } catch (error) {
    console.error("[REVIEWS]", "Delete response error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", authenticate, rateLimitMiddleware({ max: 15, windowMs: 60000, name: "review-edit" }), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const existing = await prisma.review.findUnique({ where: { id }, select: { id: true, userId: true, deletedAt: true } })
    if (!existing) {
      res.status(404).json({ error: "Review not found" })
      return
    }
    if (existing.deletedAt) {
      res.status(410).json({ error: "This review was deleted and can no longer be edited" })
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

    res.json({ review: presentReview(updated as unknown as ReviewWithResponse) })
  } catch (error) {
    console.error("[REVIEWS]", "Edit review error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// Deleting the ORIGINAL review:
// - response still exists → soft-delete (ghost placeholder stays public + in
//   the reviewee inbox so the response thread keeps its context).
// - no response → hard delete (vanishes everywhere).
// Any account type may delete rows it authored.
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

    const hasResponse = await prisma.reviewResponse.findUnique({
      where: { reviewId: id },
      select: { id: true },
    })

    if (hasResponse) {
      await prisma.review.update({
        where: { id },
        data: { deletedAt: new Date(), comment: null, updatedAt: new Date() },
      })
      clearMemCache("reviews")
      res.json({ success: true, softDeleted: true })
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
