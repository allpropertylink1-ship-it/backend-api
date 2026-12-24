import { Prisma } from "@prisma/client"
import { prisma } from "../lib/prisma"
import { config } from "../config"
import {
  deleteMetaPostsForProperty,
  shareListingToMeta,
  updateFacebookPostMessage,
  type MetaListing,
} from "./meta-social"

type SocialResult = {
  platform: string
  ok: boolean
  code: string
  message: string
  postId?: string
  postUrl?: string
}
import { shareListingToTikTok, tiktokReady } from "./tiktok-social"
import { notifyListingSharedMeta } from "../lib/listing-notifications"

/**
 * Durable share queue for organic social posts (Facebook, Instagram, TikTok).
 *
 * Why a queue:
 *  - A post takes 20 to 90 seconds. Many listings at once must run one by one.
 *  - Instagram allows 25 media publishes per rolling 24 hours. The worker
 *    checks that limit before each post and records a clear error when full.
 *  - Results and errors live in the meta_share_jobs table, so they survive
 *    restarts and show in the admin panel.
 */

export type SocialPlatform = "FACEBOOK" | "INSTAGRAM" | "TIKTOK"
export const DEFAULT_PLATFORMS: SocialPlatform[] = ["FACEBOOK", "INSTAGRAM"]

const PLATFORM_LABEL: Record<SocialPlatform, string> = {
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  TIKTOK: "TikTok",
}

/** Readable platform name, e.g. "Facebook". Unknown values stay as-is. */
export function platformLabel(platform: string): string {
  return PLATFORM_LABEL[platform.toUpperCase() as SocialPlatform] ?? platform
}

export function parsePlatforms(input: unknown): SocialPlatform[] | null {
  if (input === undefined || input === null) return null
  if (!Array.isArray(input)) return null
  const allowed: SocialPlatform[] = ["FACEBOOK", "INSTAGRAM", "TIKTOK"]
  const picked = input
    .map((p) => String(p).toUpperCase())
    .filter((p): p is SocialPlatform => (allowed as string[]).includes(p))
  return Array.from(new Set(picked))
}

export interface EnqueueResult {
  queued: boolean
  jobId?: string
  reason?: "already_queued" | "already_shared" | "not_found"
  platforms: SocialPlatform[]
}

/**
 * Create a QUEUED job for one listing. Does not run it.
 * The caller starts the worker with drainQueue() (or waits for the timer).
 */
export async function enqueueShareJob(
  property: { id: string; title: string },
  platforms: SocialPlatform[],
  force: boolean,
): Promise<EnqueueResult> {
  const active = await prisma.metaShareJob.findFirst({
    where: { propertyId: property.id, status: { in: ["QUEUED", "POSTING"] } },
    select: { id: true },
  })
  if (active) {
    return { queued: false, jobId: active.id, reason: "already_queued", platforms }
  }

  let targets = platforms
  if (!force) {
    const existing = await prisma.metaPost.findMany({
      where: { propertyId: property.id, platform: { in: platforms } },
      select: { platform: true },
    })
    const posted = new Set(existing.map((p) => p.platform))
    targets = platforms.filter((p) => !posted.has(p))
    if (targets.length === 0) {
      return { queued: false, reason: "already_shared", platforms: [] }
    }
  }

  const job = await prisma.metaShareJob.create({
    data: {
      propertyId: property.id,
      propertyTitle: property.title,
      platforms: targets.join(","),
      force,
      status: "QUEUED",
    },
    select: { id: true },
  })
  return { queued: true, jobId: job.id, platforms: targets }
}

/** True when the admin setting "Auto-post on approval" is on. */
export async function autoShareMetaOnApproval(): Promise<boolean> {
  try {
    const row = await prisma.platformSettings.findUnique({ where: { id: "singleton" } })
    const settings = (row?.settings ?? {}) as Record<string, unknown>
    return settings.autoShareMetaOnApproval === true
  } catch {
    return false
  }
}

/** Default platform list for auto-share and manual share. */
export function defaultSharePlatforms(): SocialPlatform[] {
  return [...DEFAULT_PLATFORMS, ...(tiktokReady() ? (["TIKTOK"] as SocialPlatform[]) : [])]
}

/**
 * Queue newly approved listings when the admin setting is on.
 * Returns the number of listings queued.
 */
export async function autoShareApprovedProperties(
  rows: Array<{ id: string; title: string }>,
): Promise<number> {
  if (rows.length === 0) return 0
  if (!(await autoShareMetaOnApproval())) return 0
  const platforms = defaultSharePlatforms()
  let queued = 0
  for (const row of rows) {
    const r = await enqueueShareJob(row, platforms, false)
    if (r.queued) queued += 1
  }
  if (queued > 0) void drainQueue()
  return queued
}

/**
 * Keep old social posts in line with an edited listing.
 *  - Facebook post text is updated in place.
 *  - Instagram captions cannot be edited through the API, so old Instagram
 *    posts are removed and a fresh Instagram post is queued.
 * Best-effort: never throws.
 */
export async function syncMetaAfterPropertyEdit(propertyId: string): Promise<void> {
  try {
    const property = await prisma.property.findUnique({
      where: { id: propertyId },
      select: {
        id: true,
        title: true,
        description: true,
        city: true,
        slug: true,
        coverImage: true,
        images: true,
        listingPurpose: true,
        price: true,
        currency: true,
        bedrooms: true,
        bathrooms: true,
        propertyType: true,
        isPublished: true,
        moderationStatus: true,
        deletedAt: true,
      },
    })
    if (!property || property.deletedAt || !property.isPublished || property.moderationStatus !== "APPROVED") return

    const posts = await prisma.metaPost.findMany({
      where: { propertyId },
      select: { platform: true },
    })
    if (posts.length === 0) return

    const input = property as unknown as MetaListing
    if (posts.some((p) => p.platform === "FACEBOOK")) {
      await updateFacebookPostMessage(propertyId, input)
    }
    if (posts.some((p) => p.platform === "INSTAGRAM")) {
      const removed = await deleteMetaPostsForProperty(propertyId, ["INSTAGRAM"])
      if (removed.removed > 0) {
        const enq = await enqueueShareJob({ id: property.id, title: property.title }, ["INSTAGRAM"], false)
        if (enq.queued) void drainQueue()
      }
    }
  } catch (error) {
    console.error("[SOCIAL/QUEUE]", "Post-edit sync failed:", error instanceof Error ? error.message : error)
  }
}

/** Remove Facebook/Instagram posts for a listing that was unpublished or deleted. */
export async function removeMetaPostsForProperty(propertyId: string): Promise<void> {
  try {
    await deleteMetaPostsForProperty(propertyId)
  } catch (error) {
    console.error("[SOCIAL/QUEUE]", "Remove posts failed:", error instanceof Error ? error.message : error)
  }
}

/** Count Instagram posts in the last rolling 24 hours. */
async function instagramPostsLast24h(): Promise<number> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000)
  return prisma.metaPost.count({
    where: { platform: "INSTAGRAM", createdAt: { gte: since } },
  })
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

let started = false
let processing = false
let timer: NodeJS.Timeout | null = null
let lastFinishedAt = 0

/** Start the background worker. Safe to call more than once. */
export function startMetaQueue(): void {
  if (started) return
  started = true
  // Jobs left POSTING by a crash or restart go back in the queue.
  void prisma.metaShareJob
    .updateMany({ where: { status: "POSTING" }, data: { status: "QUEUED" } })
    .catch((error) => console.error("[SOCIAL/QUEUE]", "Reset stale jobs failed:", error instanceof Error ? error.message : error))
  timer = setInterval(() => { void drainQueue() }, 10000)
  timer.unref?.()
  void drainQueue()
}

/** Process QUEUED jobs one at a time. Safe to call at any time. */
export async function drainQueue(): Promise<void> {
  if (processing) return
  processing = true
  try {
    for (;;) {
      const next = await prisma.metaShareJob.findFirst({
        where: { status: "QUEUED" },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      })
      if (!next) break

      const wait = lastFinishedAt + Math.max(0, config.meta.postIntervalMs) - Date.now()
      if (wait > 0) await sleep(wait)

      await processJob(next.id)
      lastFinishedAt = Date.now()
    }
  } catch (error) {
    console.error("[SOCIAL/QUEUE]", "Worker error:", error instanceof Error ? error.message : error)
  } finally {
    processing = false
  }
}

async function processJob(jobId: string): Promise<void> {
  const claimed = await prisma.metaShareJob.updateMany({
    where: { id: jobId, status: "QUEUED" },
    data: { status: "POSTING", startedAt: new Date() },
  })
  if (claimed.count === 0) return

  const job = await prisma.metaShareJob.findUnique({ where: { id: jobId } })
  if (!job) return

      const results: SocialResult[] = []
  try {
    const property = await prisma.property.findUnique({
      where: { id: job.propertyId },
      select: {
        id: true,
        title: true,
        description: true,
        city: true,
        slug: true,
        agentId: true,
        coverImage: true,
        images: true,
        listingPurpose: true,
        price: true,
        currency: true,
        bedrooms: true,
        bathrooms: true,
        propertyType: true,
        agent: { select: { id: true, email: true, phone: true, userTypes: true, primaryUserType: true } },
      },
    })
    if (!property) {
      await prisma.metaShareJob.update({
        where: { id: job.id },
        data: { status: "FAILED", message: "Listing no longer exists", finishedAt: new Date() },
      })
      return
    }

    const platforms = parsePlatforms(job.platforms.split(",")) ?? []
    const propertyInput = property as unknown as MetaListing

    for (const platform of platforms) {
      if (platform === "TIKTOK") {
        if (!tiktokReady()) {
          results.push({ platform: "TIKTOK", ok: false, code: "NOT_CONNECTED", message: "TikTok is not connected — skipped" })
          continue
        }
        results.push(await shareListingToTikTok(propertyInput as Parameters<typeof shareListingToTikTok>[0]))
        continue
      }

      // Per-platform duplicate guard: a listing that already went to Facebook
      // can still go to Instagram, and the reverse.
      if (!job.force) {
        const already = await prisma.metaPost.findFirst({
          where: { propertyId: property.id, platform },
          select: { postUrl: true, createdAt: true },
        })
        if (already) {
          results.push({
            platform,
            ok: true,
            code: "ALREADY_POSTED",
            message: `${PLATFORM_LABEL[platform]} already posted — skipped`,
            postUrl: already.postUrl ?? undefined,
          })
          continue
        }
      }

      if (platform === "INSTAGRAM") {
        const used = await instagramPostsLast24h()
        if (used >= config.meta.instagramDailyLimit) {
          results.push({
            platform: "INSTAGRAM",
            ok: false,
            code: "IG_DAILY_LIMIT",
            message: `Instagram daily limit reached (${config.meta.instagramDailyLimit} posts in 24h). Share the rest later.`,
          })
          continue
        }
      }

      const posted = await shareListingToMeta(propertyInput, [platform])
      results.push(...posted)
    }

    for (const r of results) {
      console.log("[SOCIAL]", "share result:", r.platform, r.ok ? "ok" : "failed", r.code, r.message, r.postUrl ?? "")
    }

    const published = results.filter((r) => r.ok && r.code === "OK")
    const failed = results.filter((r) => !r.ok)
    const status = failed.length === 0 ? "DONE" : published.length > 0 ? "PARTIAL" : "FAILED"
    const message = results
      .map((r) => `${platformLabel(r.platform)}: ${r.ok ? (r.code === "ALREADY_POSTED" ? "already posted" : "posted") : r.message}`)
      .join("; ")

    await prisma.metaShareJob.update({
      where: { id: job.id },
      data: {
        status,
        message,
        results: JSON.parse(JSON.stringify(results)) as Prisma.InputJsonValue,
        finishedAt: new Date(),
      },
    })

    if (published.length > 0 && property.agentId) {
      const owner = await prisma.user.findUnique({
        where: { id: property.agentId },
        select: { email: true, phone: true, primaryUserType: true, userTypes: true },
      })
      await notifyListingSharedMeta({
        propertyId: property.id,
        ownerId: property.agentId,
        owner: owner
          ? {
              email: owner.email,
              phone: owner.phone,
              primaryUserType: owner.primaryUserType,
              userTypes: owner.userTypes,
            }
          : null,
        listingTitle: property.title,
        city: property.city,
        slug: property.slug,
      })
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error("[SOCIAL/QUEUE]", "Job failed:", job.id, message)
    await prisma.metaShareJob
      .update({
        where: { id: job.id },
        data: {
          status: results.some((r) => r.ok) ? "PARTIAL" : "FAILED",
          message: results.length > 0 ? message : `Post failed: ${message}`,
          results: JSON.parse(JSON.stringify(results)) as Prisma.InputJsonValue,
          finishedAt: new Date(),
        },
      })
      .catch(() => {})
  }
}
