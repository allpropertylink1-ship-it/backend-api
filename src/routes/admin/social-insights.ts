import { Router, Request, Response } from "express"
import { prisma } from "../../lib/prisma"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import {
  collectSocialInsights,
  getSocialInsightsRunState,
  socialInsightsPlatformStatus,
} from "../../services/social-insights"
import { getClickReport, parseClickRange } from "../../services/click-stats"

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
      // Active posts first, archived and removed posts last (Postgres puts NULLs last on ASC).
      orderBy: [{ archivedAt: "asc" }, { deletedAt: "asc" }, { createdAt: "desc" }],
      take: 200,
      select: {
        id: true,
        platform: true,
        postId: true,
        postUrl: true,
        createdAt: true,
        deletedAt: true,
        archivedAt: true,
        property: {
          select: { id: true, title: true, city: true, slug: true, coverImage: true },
        },
        socialPost: {
          select: { id: true, label: true, body: true, images: true },
        },
      },
    })

    const range = parseClickRange(req.query.from, req.query.to)
    const postIds = posts.map((p) => p.id)
    const snapshots = postIds.length
      ? await prisma.socialInsightSnapshot.findMany({
          where: { metaPostId: { in: postIds }, snapshotDate: { gte: range.from, lte: range.to } },
          orderBy: { snapshotDate: "asc" },
        })
      : []

    // Per-day totals across live, non-archived posts for the chosen date range.
    const liveIds = new Set(posts.filter((p) => !p.deletedAt && !p.archivedAt).map((p) => p.id))
    const dayTotals = new Map<string, ReturnType<typeof emptyTotals>>()
    for (const s of snapshots) {
      if (!liveIds.has(s.metaPostId)) continue
      const bucket = dayTotals.get(s.snapshotDate) ?? { posts: 0, likes: 0, comments: 0, shares: 0, saves: 0, reach: 0 }
      bucket.posts += 1
      for (const key of ["likes", "comments", "shares", "saves", "reach"] as const) {
        if (s[key] != null) bucket[key] += s[key] as number
      }
      dayTotals.set(s.snapshotDate, bucket)
    }
    const daily = [...dayTotals.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([date, totals]) => ({ date, ...totals }))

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
      // Removed and archived posts keep their history but do not count in the live totals.
      if (!p.deletedAt && !p.archivedAt) {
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
      }
      return {
        id: p.id,
        platform: p.platform,
        postId: p.postId,
        postUrl: p.postUrl,
        createdAt: p.createdAt.toISOString(),
        removed: Boolean(p.deletedAt),
        removedAt: p.deletedAt ? p.deletedAt.toISOString() : null,
        archived: Boolean(p.archivedAt),
        archivedAt: p.archivedAt ? p.archivedAt.toISOString() : null,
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
      progress: runState.progress,
      lastRun: runState.lastRun,
      range,
      daily,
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
 * GET /api/admin/social-insights/clicks?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Call / WhatsApp / Email click counts. One person counts once per listing
 * per button per day. Also grouped by day, by source and by listing.
 */
router.get("/clicks", requireAdmin, requirePermission("socialInsights", "read"), async (req: Request, res: Response) => {
  try {
    const range = parseClickRange(req.query.from, req.query.to)
    const targetParam = String(req.query.targetType || "").toUpperCase()
    const targetType = targetParam === "PROPERTY" || targetParam === "SERVICE" ? targetParam : undefined
    const report = await getClickReport({ range, targetType })
    res.json(report)
  } catch (error) {
    console.error("[ADMIN/SOCIAL-INSIGHTS]", "Click report error:", error instanceof Error ? error.message : error)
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

/**
 * PATCH /api/admin/social-insights/:id/archive
 * Hide or show a post card in the Social Insights list. Does not touch the
 * post on the platform and does not remove its saved snapshots.
 */
router.patch("/:id/archive", requireAdmin, requirePermission("socialInsights", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const body = (req.body ?? {}) as { archived?: boolean }
    const archived = body.archived !== false
    const existing = await prisma.metaPost.findUnique({ where: { id }, select: { id: true } })
    if (!existing) { res.status(404).json({ error: "Post not found" }); return }
    await prisma.metaPost.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } })
    await prisma.auditLog.create({
      data: {
        action: archived ? "ARCHIVE_SOCIAL_POST" : "UNARCHIVE_SOCIAL_POST",
        entityType: "META_POST",
        entityId: id,
        newData: { adminId: req.adminId, adminEmail: req.adminEmail },
      },
    })
    res.json({ success: true, archived })
  } catch (error) {
    console.error("[ADMIN/SOCIAL-INSIGHTS]", "Archive error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/**
 * DELETE /api/admin/social-insights/:id
 * Delete the saved record and its snapshots from the admin panel only. The
 * post on Facebook, Instagram or TikTok is not touched.
 */
router.delete("/:id", requireAdmin, requirePermission("socialInsights", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const existing = await prisma.metaPost.findUnique({ where: { id }, select: { id: true, platform: true, postId: true } })
    if (!existing) { res.status(404).json({ error: "Post not found" }); return }
    await prisma.metaPost.delete({ where: { id } })
    await prisma.auditLog.create({
      data: {
        action: "DELETE_SOCIAL_POST_RECORD",
        entityType: "META_POST",
        entityId: id,
        newData: { adminId: req.adminId, adminEmail: req.adminEmail, platform: existing.platform, postId: existing.postId },
      },
    })
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/SOCIAL-INSIGHTS]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/**
 * POST /api/admin/social-insights/bulk
 * Archive, unarchive or delete saved records for many posts at once.
 * Body: { action: "archive" | "unarchive" | "delete", ids: string[] }
 */
router.post("/bulk", requireAdmin, requirePermission("socialInsights", "write"), async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as { action?: string; ids?: unknown }
    const action = String(body.action || "")
    const ids = Array.isArray(body.ids) ? body.ids.filter((v): v is string => typeof v === "string" && v.length > 0) : []
    const uniqueIds = Array.from(new Set(ids))
    if (!["archive", "unarchive", "delete"].includes(action)) {
      res.status(400).json({ error: "Action must be archive, unarchive or delete" })
      return
    }
    if (uniqueIds.length === 0 || uniqueIds.length > 200) {
      res.status(400).json({ error: "Pick between 1 and 200 posts" })
      return
    }
    let count = 0
    if (action === "archive") {
      const result = await prisma.metaPost.updateMany({ where: { id: { in: uniqueIds } }, data: { archivedAt: new Date() } })
      count = result.count
    } else if (action === "unarchive") {
      const result = await prisma.metaPost.updateMany({ where: { id: { in: uniqueIds } }, data: { archivedAt: null } })
      count = result.count
    } else {
      const result = await prisma.metaPost.deleteMany({ where: { id: { in: uniqueIds } } })
      count = result.count
    }
    await prisma.auditLog.create({
      data: {
        action: `BULK_${action.toUpperCase()}_SOCIAL_POST`,
        entityType: "META_POST",
        entityId: uniqueIds.join(","),
        newData: { adminId: req.adminId, adminEmail: req.adminEmail, count, ids: uniqueIds },
      },
    })
    res.json({ success: true, count })
  } catch (error) {
    console.error("[ADMIN/SOCIAL-INSIGHTS]", "Bulk error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
