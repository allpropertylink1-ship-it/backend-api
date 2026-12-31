import { Router, Request, Response } from "express"
import jwt from "jsonwebtoken"
import { config } from "../../config"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import {
  buildMetaConnectUrl,
  exchangeMetaCode,
  getMetaAccountStatus,
} from "../../services/social-accounts"
import { tiktokReady, tiktokConnectionStatus } from "../../services/tiktok-social"
import { prisma } from "../../lib/prisma"
import { rateLimitMiddleware } from "../../middleware/rate-limit"
import {
  cancelShareJob,
  defaultSharePlatforms,
  drainQueue,
  enqueueContentShareJob,
  parsePlatforms,
  rescheduleShareJob,
  type SocialPlatform,
} from "../../services/meta-queue"
import { generateSocialDraft, getAiDraftConfig } from "../../services/social-draft"
import { deleteMetaPostRecord } from "../../services/meta-social"

/**
 * Social account connections.
 *   GET  /api/admin/social/status        — Meta and TikTok connection state
 *   POST /api/admin/social/meta/connect  — returns the Facebook login URL
 *   GET  /api/admin/social/meta/callback — Facebook sends the admin back here
 *
 * The callback is opened by Facebook in the browser, so it is authorised by
 * the signed, short-lived state value, not by a cookie.
 */

const router = Router()

router.get("/status", requireAdmin, requirePermission("properties", "read"), async (_req: Request, res: Response) => {
  try {
    const meta = await getMetaAccountStatus()
    const aiDraft = await getAiDraftConfig()
    res.json({
      meta,
      metaConfigured: Boolean(config.meta.pageAccessToken && config.meta.pageId),
      metaAppConfigured: Boolean(config.meta.appId && config.meta.appSecret),
      tiktok: tiktokConnectionStatus(),
      aiDraft: aiDraft.configured,
      aiDraftKeySet: aiDraft.keySet,
      aiDraftModel: aiDraft.model,
      aiDraftEnvModel: aiDraft.envModel,
      aiDraftModelFromAdmin: aiDraft.modelFromAdmin,
    })
  } catch (error) {
    console.error("[ADMIN/SOCIAL]", "Status error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Could not read social account status" })
  }
})

router.post("/meta/connect", requireAdmin, requirePermission("properties", "write"), (req: Request, res: Response) => {
  if (!config.meta.appId || !config.meta.appSecret) {
    res.status(400).json({
      error: "META_APP_ID / META_APP_SECRET are missing on the backend. Add them to the backend .env, then restart.",
      code: "NO_KEYS",
    })
    return
  }
  const state = jwt.sign(
    { purpose: "meta_connect", adminId: req.adminId },
    config.jwt.accessSecret,
    { expiresIn: "15m" },
  )
  res.json({ url: buildMetaConnectUrl(state) })
})

router.get("/meta/callback", async (req: Request, res: Response) => {
  const adminUrl = config.adminUrl.replace(/\/+$/, "")
  const redirect = (status: string, detail?: string) => {
    const params = new URLSearchParams({ meta: status })
    if (detail) params.set("reason", detail.slice(0, 180))
    res.redirect(`${adminUrl}/properties?${params.toString()}`)
  }

  const error = typeof req.query.error === "string" ? req.query.error : ""
  if (error) {
    console.error("[ADMIN/SOCIAL]", "Meta consent refused:", error, req.query.error_description)
    redirect("denied", error)
    return
  }
  const state = typeof req.query.state === "string" ? req.query.state : ""
  const code = typeof req.query.code === "string" ? req.query.code : ""
  if (!state || !code) {
    redirect("error", "missing code or state")
    return
  }
  try {
    const payload = jwt.verify(state, config.jwt.accessSecret) as { purpose?: string }
    if (payload.purpose !== "meta_connect") throw new Error("bad state")
  } catch {
    redirect("error", "the connect link expired, try again")
    return
  }

  try {
    const result = await exchangeMetaCode(code)
    if (!result.ok) {
      console.error("[ADMIN/SOCIAL]", "Meta connect failed:", result.error)
      redirect("error", result.error)
      return
    }
    redirect("connected")
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error("[ADMIN/SOCIAL]", "Meta code exchange failed:", message)
    redirect("error", message)
  }
})

// ---------------------------------------------------------------------------
// Free social posts, scheduling and AI draft
// ---------------------------------------------------------------------------

function parseSchedule(raw: unknown): { ok: true; value: Date | null } | { ok: false } {
  if (raw === undefined || raw === null || raw === "") return { ok: true, value: null }
  if (typeof raw !== "string") return { ok: false }
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return { ok: false }
  return { ok: true, value: d }
}

function normalizeImages(raw: unknown): string[] | null {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) return null
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== "string") return null
    const url = item.trim()
    if (!url) continue
    if (!url.startsWith("/uploads/") && !/^https?:\/\//i.test(url)) return null
    if (!out.includes(url)) out.push(url)
  }
  if (out.length > 10) return null
  return out
}

function normalizeLink(raw: unknown): { ok: true; value: string | null | undefined } | { ok: false } {
  if (raw === undefined) return { ok: true, value: undefined }
  if (raw === null) return { ok: true, value: null }
  if (typeof raw !== "string") return { ok: false }
  const value = raw.trim()
  if (!value) return { ok: true, value: null }
  if (!/^https?:\/\//i.test(value)) return { ok: false }
  return { ok: true, value }
}

/** GET /api/admin/social/posts — free posts with their latest job and platform posts. */
router.get("/posts", requireAdmin, requirePermission("socialInsights", "read"), async (_req: Request, res: Response) => {
  try {
    const posts = await prisma.socialPost.findMany({
      orderBy: [{ archivedAt: "asc" }, { createdAt: "desc" }],
      take: 100,
      select: {
        id: true,
        label: true,
        body: true,
        images: true,
        link: true,
        createdAt: true,
        archivedAt: true,
        metaPosts: {
          select: { id: true, platform: true, postUrl: true, deletedAt: true },
          orderBy: { createdAt: "desc" },
        },
        shareJobs: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { id: true, status: true, message: true, platforms: true, scheduledAt: true, createdAt: true, finishedAt: true },
        },
      },
    })
    res.json({ posts })
  } catch (error) {
    console.error("[ADMIN/SOCIAL]", "List posts error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** POST /api/admin/social/posts — create a free post and queue it (now or later). */
router.post("/posts", requireAdmin, requirePermission("socialInsights", "write"), async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as {
      label?: string
      body?: string
      images?: unknown
      link?: unknown
      platforms?: unknown
      scheduledAt?: unknown
    }
    const text = String(body.body || "").trim()
    if (!text) { res.status(400).json({ error: "Post text is required" }); return }
    if (text.length > 4000) { res.status(400).json({ error: "Post text is too long (max 4000 characters)" }); return }
    const images = normalizeImages(body.images)
    if (images === null) { res.status(400).json({ error: "Images must be up to 10 local or http(s) image URLs" }); return }
    const link = normalizeLink(body.link)
    if (!link.ok) { res.status(400).json({ error: "Link must start with http:// or https://" }); return }

    const requested = parsePlatforms(body.platforms)
    const platforms: SocialPlatform[] = requested && requested.length > 0 ? requested : defaultSharePlatforms()
    if (platforms.length === 0) { res.status(400).json({ error: "Pick at least one platform" }); return }
    if ((platforms.includes("INSTAGRAM") || platforms.includes("TIKTOK")) && images.length === 0) {
      res.status(400).json({ error: "Instagram and TikTok posts need at least one photo" })
      return
    }
    if (platforms.includes("TIKTOK") && !tiktokReady()) {
      res.status(400).json({ error: "TikTok is not connected. Use Connect TikTok on the Properties page first." })
      return
    }
    const schedule = parseSchedule(body.scheduledAt)
    if (!schedule.ok) { res.status(400).json({ error: "Invalid schedule time" }); return }

    const label = String(body.label || "").trim().slice(0, 120) || text.split("\n")[0].slice(0, 60)
    const post = await prisma.socialPost.create({
      data: {
        label,
        body: text,
        images,
        link: link.value ?? null,
        createdBy: req.adminId ?? null,
      },
      select: { id: true, label: true, body: true, images: true, link: true, createdAt: true },
    })
    const job = await enqueueContentShareJob({ id: post.id, label }, platforms, { scheduledAt: schedule.value })
    if (job.queued) void drainQueue()
    res.status(201).json({ post, job })
  } catch (error) {
    console.error("[ADMIN/SOCIAL]", "Create post error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** PATCH /api/admin/social/posts/:id — edit a post that has not gone out yet. */
router.patch("/posts/:id", requireAdmin, requirePermission("socialInsights", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const existing = await prisma.socialPost.findUnique({
      where: { id },
      select: { id: true, _count: { select: { metaPosts: true } } },
    })
    if (!existing) { res.status(404).json({ error: "Post not found" }); return }
    if (existing._count.metaPosts > 0) {
      res.status(409).json({ error: "This post already went out to a platform. Create a new post instead." })
      return
    }
    const posting = await prisma.metaShareJob.findFirst({ where: { socialPostId: id, status: "POSTING" }, select: { id: true } })
    if (posting) { res.status(409).json({ error: "This post is going out right now. Try again in a moment." }); return }

    const body = (req.body ?? {}) as { label?: string; body?: string; images?: unknown; link?: unknown }
    const data: Record<string, unknown> = {}
    if (typeof body.label === "string") data.label = body.label.trim().slice(0, 120) || null
    if (typeof body.body === "string") {
      const text = body.body.trim()
      if (!text) { res.status(400).json({ error: "Post text is required" }); return }
      if (text.length > 4000) { res.status(400).json({ error: "Post text is too long (max 4000 characters)" }); return }
      data.body = text
    }
    if (body.images !== undefined) {
      const images = normalizeImages(body.images)
      if (images === null) { res.status(400).json({ error: "Images must be up to 10 local or http(s) image URLs" }); return }
      data.images = images
    }
    if (body.link !== undefined) {
      const link = normalizeLink(body.link)
      if (!link.ok) { res.status(400).json({ error: "Link must start with http:// or https://" }); return }
      data.link = link.value
    }
    const updated = await prisma.socialPost.update({ where: { id }, data })
    res.json({ post: updated })
  } catch (error) {
    console.error("[ADMIN/SOCIAL]", "Update post error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** PATCH /api/admin/social/posts/:id/archive — hide or show a free post in the list. */
router.patch("/posts/:id/archive", requireAdmin, requirePermission("socialInsights", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const body = (req.body ?? {}) as { archived?: boolean }
    const archived = body.archived !== false
    const existing = await prisma.socialPost.findUnique({ where: { id }, select: { id: true } })
    if (!existing) { res.status(404).json({ error: "Post not found" }); return }
    await prisma.socialPost.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } })
    await prisma.auditLog.create({
      data: {
        action: archived ? "ARCHIVE_FREE_SOCIAL_POST" : "UNARCHIVE_FREE_SOCIAL_POST",
        entityType: "SOCIAL_POST",
        entityId: id,
        newData: { adminId: req.adminId, adminEmail: req.adminEmail },
      },
    })
    res.json({ success: true, archived })
  } catch (error) {
    console.error("[ADMIN/SOCIAL]", "Archive post error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** DELETE /api/admin/social/posts/:id — delete a post that never went out. */
router.delete("/posts/:id", requireAdmin, requirePermission("socialInsights", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const existing = await prisma.socialPost.findUnique({
      where: { id },
      select: { id: true, _count: { select: { metaPosts: true } } },
    })
    if (!existing) { res.status(404).json({ error: "Post not found" }); return }
    if (existing._count.metaPosts > 0) {
      res.status(409).json({ error: "This post already went out to a platform, so it stays for its stats." })
      return
    }
    await prisma.metaShareJob.updateMany({
      where: { socialPostId: id, status: { in: ["QUEUED", "POSTING"] } },
      data: { status: "CANCELLED", message: "Post was deleted", finishedAt: new Date() },
    })
    await prisma.socialPost.delete({ where: { id } })
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/SOCIAL]", "Delete post error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** GET /api/admin/social/jobs — scheduled and recent share jobs (listings and free posts). */
router.get("/jobs", requireAdmin, requirePermission("socialInsights", "read"), async (_req: Request, res: Response) => {
  try {
    const jobs = await prisma.metaShareJob.findMany({
      where: {
        OR: [
          { status: { in: ["QUEUED", "POSTING"] } },
          { createdAt: { gte: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000) } },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        propertyId: true,
        socialPostId: true,
        propertyTitle: true,
        platforms: true,
        status: true,
        message: true,
        scheduledAt: true,
        createdAt: true,
        finishedAt: true,
      },
    })
    res.json({ jobs })
  } catch (error) {
    console.error("[ADMIN/SOCIAL]", "List jobs error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** PATCH /api/admin/social/jobs/:id — change the start time or cancel a waiting job. */
router.patch("/jobs/:id", requireAdmin, requirePermission("socialInsights", "write"), async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    const body = (req.body ?? {}) as { cancel?: boolean; scheduledAt?: unknown }
    if (body.cancel === true) {
      const ok = await cancelShareJob(id)
      if (!ok) { res.status(409).json({ error: "This job is no longer waiting to post." }); return }
      res.json({ success: true })
      return
    }
    const schedule = parseSchedule(body.scheduledAt)
    if (!schedule.ok) { res.status(400).json({ error: "Invalid schedule time" }); return }
    const ok = await rescheduleShareJob(id, schedule.value)
    if (!ok) { res.status(409).json({ error: "This job is no longer waiting to post." }); return }
    res.json({ success: true, scheduledAt: schedule.value ? schedule.value.toISOString() : null })
  } catch (error) {
    console.error("[ADMIN/SOCIAL]", "Update job error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/** POST /api/admin/social/draft — AI caption draft. The admin reviews it before posting. */
router.post(
  "/draft",
  requireAdmin,
  requirePermission("socialInsights", "write"),
  rateLimitMiddleware({ max: 20, windowMs: 60 * 1000, name: "social-draft" }),
  async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as { prompt?: string; platform?: string; kind?: string; facts?: unknown }
      const prompt = String(body.prompt || "").trim().slice(0, 800)
      const facts = Array.isArray(body.facts)
        ? body.facts.filter((f): f is string => typeof f === "string").map((f) => f.slice(0, 300)).slice(0, 20)
        : []
      if (!prompt && facts.length === 0) {
        res.status(400).json({ error: "Add an idea or some facts before asking for a draft" })
        return
      }
      const result = await generateSocialDraft({
        prompt,
        platform: body.platform,
        kind: body.kind === "listing" ? "listing" : "free",
        facts,
      })
      if (!result.ok) {
        const status = result.code === "NOT_CONFIGURED" ? 503 : result.code === "EMPTY" ? 502 : 502
        res.status(status).json({ error: result.error || "AI draft failed", code: result.code })
        return
      }
      res.json({ text: result.text })
    } catch (error) {
      console.error("[ADMIN/SOCIAL]", "Draft error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

/** DELETE /api/admin/social/meta-posts/:id — remove one posted item from its platform. */
router.delete(
  "/meta-posts/:id",
  requireAdmin,
  requirePermission("socialInsights", "write"),
  async (req: Request, res: Response) => {
    try {
      const result = await deleteMetaPostRecord(String(req.params.id))
      if (result.code === "NOT_FOUND") {
        res.status(404).json({ error: "Post not found" })
        return
      }
      if (!result.ok) {
        res.status(502).json({ error: result.message || "Could not remove the post from the platform" })
        return
      }
      await prisma.auditLog.create({
        data: {
          action: "DELETE_SOCIAL_POST",
          entityType: "META_POST",
          entityId: String(req.params.id),
          newData: { adminId: req.adminId, adminEmail: req.adminEmail, message: result.message },
        },
      })
      res.json({ success: true, message: result.message })
    } catch (error) {
      console.error("[ADMIN/SOCIAL]", "Delete post error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

export default router
