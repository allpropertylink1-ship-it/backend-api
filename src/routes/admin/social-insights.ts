import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import {
  collectSocialInsights,
  getSocialInsightsRunState,
  socialInsightsPlatformStatus,
} from "../../services/social-insights"

const router = Router()

const PLATFORMS = ["FACEBOOK", "INSTAGRAM", "TIKTOK"] as const

interface SnapshotView {
  date: string
  likes: number | null
  comments: number | null
  shares: number | null
  saves: number | null
  reach: number | null
  error: string | null
  fetchedAt: string
}

function serializeSnapshot(s: {
  snapshotDate: string
  likes: number | null
  comments: number | null
  shares: number | null
  saves: number | null
  reach: number | null
  error: string | null
  fetchedAt: Date
}): SnapshotView {
  return {
    date: s.snapshotDate,
    likes: s.likes,
    comments: s.comments,
    shares: s.shares,
    saves: s.saves,
    reach: s.reach,
    error: s.error,
    fetchedAt: s.fetchedAt.toISOString(),
  }
}

function emptyTotals() {
  return { posts: 0, likes: 0, comments: 0, shares: 0, saves: 0, reach: 0 }
}

/**
 * GET /api/admin/social-insights?platform=FACEBOOK
 * Saved organic posts with their latest snapshot and daily history (last 60 days).
 */
router.get("/", requireAdmin, requirePermission("socialInsights", "read"), async (req: Request, res: Response) => {
  try {
    const platformParam = String(req.query.platform || "").toUpperCase()
    const platform = (PLATFORMS as readonly string[]).includes(platformParam) ? platformParam : ""

    const posts = await prisma.metaPost.findMany({
      where: platform ? { platform } : undefined,
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        id: true,
        platform: true,
        postId: true,
        postUrl: true,
        createdAt: true,
        property: {
          select: { id: true, title: true, city: true, slug: true, coverImage: true },
        },
        socialPost: {
          select: { id: true, label: true, body: true, images: true },
        },
      },
    })

    const postIds = posts.map((p) => p.id)
    const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    const snapshots = postIds.length
      ? await prisma.socialInsightSnapshot.findMany({
          where: { metaPostId: { in: postIds }, snapshotDate: { gte: since } },
          orderBy: { snapshotDate: "asc" },
        })
      : []

    const byPost = new Map<string, SnapshotView[]>()
    for (const s of snapshots) {
      const view = serializeSnapshot(s)
      const list = byPost.get(s.metaPostId) || []
      list.push(view)
      byPost.set(s.metaPostId, list)
    }

    const totals = emptyTotals()
    const byPlatform: Record<string, ReturnType<typeof emptyTotals>> = {}
    for (const p of PLATFORMS) byPlatform[p] = emptyTotals()

    const postViews = posts.map((p) => {
      const history = byPost.get(p.id) || []
      const latest = history.length > 0 ? history[history.length - 1] : null
      totals.posts += 1
      const bucket = byPlatform[p.platform] || (byPlatform[p.platform] = emptyTotals())
      bucket.posts += 1
      if (latest) {
        for (const key of ["likes", "comments", "shares", "saves", "reach"] as const) {
          const value = latest[key]
          if (value != null) {
            totals[key] += value
            bucket[key] += value
          }
        }
      }
      return {
        id: p.id,
        platform: p.platform,
        postId: p.postId,
        postUrl: p.postUrl,
        createdAt: p.createdAt.toISOString(),
        property: p.property,
        socialPost: p.socialPost
          ? { id: p.socialPost.id, label: p.socialPost.label, coverImage: p.socialPost.images[0] ?? null }
          : null,
        latest,
        history,
      }
    })

    const runState = getSocialInsightsRunState()
    res.json({
      configured: socialInsightsPlatformStatus(),
      refreshing: runState.running,
      lastRun: runState.lastRun,
      summary: totals,
      byPlatform,
      posts: postViews,
    })
  } catch (error) {
    console.error("[ADMIN/SOCIAL-INSIGHTS]", "Overview error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/**
 * POST /api/admin/social-insights/refresh
 * Starts a collection run in the background and answers 202 at once.
 */
router.post("/refresh", requireAdmin, requirePermission("socialInsights", "write"), (req: Request, res: Response) => {
  const state = getSocialInsightsRunState()
  if (state.running) {
    res.status(409).json({ error: "A refresh is already running. Try again in a moment." })
    return
  }
  void collectSocialInsights({ trigger: "manual" })
  res.status(202).json({
    started: true,
    message: "Collecting the latest stats from Facebook, Instagram and TikTok. This can take up to a minute.",
  })
})

export default router
