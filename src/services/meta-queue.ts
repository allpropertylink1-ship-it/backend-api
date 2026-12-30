import { Prisma } from "@prisma/client"
import { prisma } from "../lib/prisma"
import { config } from "../config"
import {
  deleteMetaPostsForProperty,
  shareContentPostToMeta,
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
import { shareContentPostToTikTok, shareListingToTikTok, tiktokReady } from "./tiktok-social"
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
export interface ShareJobOptions {
  /** Wait until this time (UTC) before posting. Null or missing = post now. */
  scheduledAt?: Date | null
  /** Admin-written caption. Null = build from the listing. */
  captionOverride?: string | null
}

export async function enqueueShareJob(
  property: { id: string; title: string },
  platforms: SocialPlatform[],
  force: boolean,
  opts?: ShareJobOptions,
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
      scheduledAt: opts?.scheduledAt ?? null,
      captionOverride: opts?.captionOverride?.trim() ? opts.captionOverride.trim() : null,
    },
    select: { id: true },
  })
  return { queued: true, jobId: job.id, platforms: targets }
}

/** Create a QUEUED job for a free social post. Does not run it. */
export async function enqueueContentShareJob(
  post: { id: string; label: string },
  platforms: SocialPlatform[],
  opts?: ShareJobOptions,
): Promise<EnqueueResult> {
  const active = await prisma.metaShareJob.findFirst({
    where: { socialPostId: post.id, status: { in: ["QUEUED", "POSTING"] } },
    select: { id: true },
  })
  if (active) {
    return { queued: false, jobId: active.id, reason: "already_queued", platforms }
  }
  const existing = await prisma.metaPost.findMany({
    where: { socialPostId: post.id, deletedAt: null, platform: { in: platforms } },
    select: { platform: true },
  })
  const posted = new Set(existing.map((p) => p.platform))
  const targets = platforms.filter((p) => !posted.has(p))
  if (targets.length === 0) {
    return { queued: false, reason: "already_shared", platforms: [] }
  }
  const job = await prisma.metaShareJob.create({
    data: {
      socialPostId: post.id,
      propertyTitle: post.label,
      platforms: targets.join(","),
      force: false,
      status: "QUEUED",
      scheduledAt: opts?.scheduledAt ?? null,
    },
    select: { id: true },
  })
  return { queued: true, jobId: job.id, platforms: targets }
}

/** Cancel a job that is still waiting to post. */
export async function cancelShareJob(jobId: string, reason = "Cancelled by an admin"): Promise<boolean> {
  const res = await prisma.metaShareJob.updateMany({
    where: { id: jobId, status: "QUEUED" },
    data: { status: "CANCELLED", message: reason, finishedAt: new Date() },
  })
  return res.count > 0
}

/** Change the start time of a queued job. Null = post as soon as possible. */
export async function rescheduleShareJob(jobId: string, scheduledAt: Date | null): Promise<boolean> {
  const res = await prisma.metaShareJob.updateMany({
    where: { id: jobId, status: "QUEUED" },
    data: { scheduledAt },
  })
  if (res.count > 0) void drainQueue()
  return res.count > 0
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
        where: { status: "QUEUED", OR: [{ scheduledAt: null }, { scheduledAt: { lte: new Date() } }] },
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

/** Earliest time a new Instagram post can go out after today's limit is full. */
async function instagramNextFreeSlot(): Promise<Date> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const oldest = await prisma.metaPost.findFirst({
    where: { platform: "INSTAGRAM", createdAt: { gte: since } },
    orderBy: { createdAt: "asc" },
    select: { createdAt: true },
  })
  if (!oldest) return new Date(Date.now() + 60 * 1000)
  return new Date(oldest.createdAt.getTime() + 24 * 60 * 60 * 1000 + 2 * 60 * 1000)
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
    const platforms = parsePlatforms(job.platforms.split(",")) ?? []

    let property: {
      id: string
      title: string
      description: string
      city: string
      slug: string
      agentId: string | null
      coverImage: string | null
      images: unknown
      listingPurpose: string | null
      price: unknown
      currency: string
      bedrooms: number | null
      bathrooms: number | null
      propertyType: string
    } | null = null
    let content: { id: string; body: string; images: string[]; link: string | null } | null = null

    if (job.socialPostId) {
      content = await prisma.socialPost.findUnique({
        where: { id: job.socialPostId },
        select: { id: true, body: true, images: true, link: true },
      })
      if (!content) {
        await prisma.metaShareJob.update({
          where: { id: job.id },
          data: { status: "FAILED", message: "Post no longer exists", finishedAt: new Date() },
        })
        return
      }
    } else if (job.propertyId) {
      property = await prisma.property.findUnique({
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
        },
      })
      if (!property) {
        await prisma.metaShareJob.update({
          where: { id: job.id },
          data: { status: "FAILED", message: "Listing no longer exists", finishedAt: new Date() },
        })
        return
      }
    } else {
      await prisma.metaShareJob.update({
        where: { id: job.id },
        data: { status: "FAILED", message: "Job has no listing or post", finishedAt: new Date() },
      })
      return
    }

    // A scheduled Instagram-only job waits for the next free slot when the
    // rolling 24-hour limit is full. Immediate posts still fail with a clear
    // reason, so the admin can choose a time.
    if (job.scheduledAt && platforms.length === 1 && platforms[0] === "INSTAGRAM") {
      const used = await instagramPostsLast24h()
      if (used >= config.meta.instagramDailyLimit) {
        const next = await instagramNextFreeSlot()
        await prisma.metaShareJob.update({
          where: { id: job.id },
          data: {
            status: "QUEUED",
            scheduledAt: next,
            startedAt: null,
            message: `Moved to the next free time because the Instagram daily limit is full. New time: ${next.toISOString()}.`,
          },
        })
        console.log("[SOCIAL/QUEUE]", "Deferred Instagram job", job.id, "to", next.toISOString())
        return
      }
    }

    const propertyInput = property as unknown as MetaListing

    for (const platform of platforms) {
      if (platform === "TIKTOK") {
        if (!tiktokReady()) {
          results.push({ platform: "TIKTOK", ok: false, code: "NOT_CONNECTED", message: "TikTok is not connected — skipped" })
          continue
        }
        if (content) {
          results.push(await shareContentPostToTikTok(content))
        } else {
          results.push(await shareListingToTikTok(propertyInput as Parameters<typeof shareListingToTikTok>[0], job.captionOverride))
        }
        continue
      }

      // Per-platform duplicate guard (listings only): a listing that already
      // went to Facebook can still go to Instagram, and the reverse.
      if (!job.force && property) {
        const already = await prisma.metaPost.findFirst({
          where: { propertyId: property.id, platform, deletedAt: null },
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

      const posted = content
        ? await shareContentPostToMeta(content, [platform])
        : await shareListingToMeta(propertyInput, [platform], job.captionOverride)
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

    if (published.length > 0 && property && property.agentId) {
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
