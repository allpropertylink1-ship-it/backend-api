import { prisma } from "../lib/prisma"
import { auditLogStore } from "../lib/audit"
import { createListingAd, createPostAd } from "./meta-ads"

/**
 * Durable paid-boost queue. Jobs live in ad_boost_jobs, so a restart in the
 * middle of creating an ad no longer leaves a job stuck on "CREATING".
 * A job that was interrupted before Meta returned a campaign ID is retried
 * once; a job that already has a campaign ID is marked failed so we never
 * create a second campaign by accident.
 */

let started = false
let processing = false
let timer: NodeJS.Timeout | null = null

const STALE_MS = 15 * 60 * 1000

async function recoverStaleJobs(): Promise<void> {
  const cutoff = new Date(Date.now() - STALE_MS)
  try {
    await prisma.adBoostJob.updateMany({
      where: { status: "CREATING", startedAt: { lt: cutoff }, campaignId: null, attempts: { lt: 1 } },
      data: { status: "QUEUED" },
    })
    await prisma.adBoostJob.updateMany({
      where: { status: "CREATING", startedAt: { lt: cutoff } },
      data: {
        status: "FAILED",
        error: "Boost was interrupted by a server restart. Check Meta Ads Manager before trying again.",
        finishedAt: new Date(),
      },
    })
  } catch (error) {
    console.error("[ADS/QUEUE]", "Recover stale jobs failed:", error instanceof Error ? error.message : error)
  }
}

export function startAdBoostQueue(): void {
  if (started) return
  started = true
  void recoverStaleJobs().then(() => drainAdQueue())
  timer = setInterval(() => { void drainAdQueue() }, 10000)
  timer.unref?.()
}

export async function drainAdQueue(): Promise<void> {
  if (processing) return
  processing = true
  try {
    for (;;) {
      const next = await prisma.adBoostJob.findFirst({
        where: { status: "QUEUED" },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      })
      if (!next) break
      await processJob(next.id)
    }
  } catch (error) {
    console.error("[ADS/QUEUE]", "Worker error:", error instanceof Error ? error.message : error)
  } finally {
    processing = false
  }
}

async function processJob(jobId: string): Promise<void> {
  const claimed = await prisma.adBoostJob.updateMany({
    where: { id: jobId, status: "QUEUED" },
    data: { status: "CREATING", startedAt: new Date(), attempts: { increment: 1 } },
  })
  if (claimed.count === 0) return

  const job = await prisma.adBoostJob.findUnique({ where: { id: jobId } })
  if (!job) return

  let finalStatus: "DONE" | "FAILED" = "FAILED"
  let finalMessage: string | null = null
  let finalError: string | null = null
  let campaignId: string | null = null

  try {
    const boostOpts = {
      dailyBudget: job.dailyBudget,
      durationDays: job.durationDays,
      specialAdCategory: job.specialAdCategory as never,
      active: true,
    }
    if (job.metaPostId) {
      const post = await prisma.metaPost.findUnique({
        where: { id: job.metaPostId },
        select: {
          id: true,
          platform: true,
          postId: true,
          deletedAt: true,
          property: { select: { title: true } },
          socialPost: { select: { label: true, body: true } },
        },
      })
      if (!post || post.deletedAt) {
        finalError = "Post not found or already removed"
      } else {
        const label = (post.property?.title || post.socialPost?.label || post.socialPost?.body || "Social post")
          .split("\n")[0]
          .trim()
        const result = await createPostAd(
          { id: post.id, platform: post.platform, postId: post.postId, title: label },
          boostOpts,
        )
        campaignId = result.campaignId ?? null
        if (result.ok) {
          finalStatus = "DONE"
          finalMessage = result.message
        } else {
          finalStatus = "FAILED"
          finalError = result.message || "Meta rejected the boost request"
        }
      }
    } else if (!job.propertyId) {
      finalError = "Boost job has no listing or post"
    } else {
      const property = await prisma.property.findUnique({
        where: { id: job.propertyId },
        select: {
          id: true,
          title: true,
          description: true,
          city: true,
          slug: true,
          coverImage: true,
          price: true,
          currency: true,
          listingPurpose: true,
          deletedAt: true,
        },
      })
      if (!property || property.deletedAt) {
        finalError = "Listing not found or already deleted"
      } else {
        const result = await createListingAd(
          {
            id: property.id,
            title: property.title,
            description: property.description,
            city: property.city,
            slug: property.slug,
            coverImage: property.coverImage,
            price: property.price != null ? Number(property.price) : null,
            currency: property.currency,
            listingPurpose: property.listingPurpose ?? undefined,
          },
          boostOpts,
        )
        campaignId = result.campaignId ?? null
        if (result.ok) {
          finalStatus = "DONE"
          finalMessage = result.message
        } else {
          finalStatus = "FAILED"
          finalError = result.message || "Meta rejected the boost request"
        }
      }
    }
  } catch (error) {
    finalStatus = "FAILED"
    finalError = error instanceof Error ? error.message : "Boost failed"
  }

  await prisma.adBoostJob
    .update({
      where: { id: job.id },
      data: { status: finalStatus, message: finalMessage, error: finalError, campaignId, finishedAt: new Date() },
    })
    .catch((error) => console.error("[ADS/QUEUE]", "Job update failed:", job.id, error instanceof Error ? error.message : error))

  try {
    await auditLogStore.create({
      action: job.metaPostId ? "BOOST_POST" : "BOOST_LISTING",
      entityType: job.metaPostId ? "META_POST" : "PROPERTY",
      entityId: job.metaPostId ?? job.propertyId ?? job.id,
      newData: {
        jobId: job.id,
        propertyTitle: job.propertyTitle,
        metaPostId: job.metaPostId ?? undefined,
        postPlatform: job.postPlatform ?? undefined,
        dailyBudget: job.dailyBudget,
        durationDays: job.durationDays,
        specialAdCategory: job.specialAdCategory,
        status: finalStatus,
        campaignId,
        error: finalError ?? undefined,
        adminId: job.adminId ?? undefined,
      },
      adminId: job.adminId ?? undefined,
      ipAddress: undefined,
    })
  } catch {
    // audit must never affect the result
  }
  console.log("[ADS/QUEUE]", "Boost job", job.id, "for", job.metaPostId ?? job.propertyId, "->", finalStatus, finalError ?? finalMessage ?? "")
}
