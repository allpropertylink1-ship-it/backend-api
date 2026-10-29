import * as crypto from "crypto"
import * as fs from "fs"
import * as path from "path"
import { prisma } from "./prisma"
import { Prisma } from "@prisma/client"
import { invalidateCache } from "./cache-invalidate"
import { getUploadsDir } from "./uploads"
import { featureFlagStore } from "./feature-flags"
import { sendEmail, sendListingCheckEmail, sendInactivePurgeWarningEmail } from "../services/email"
import { sendWhatsApp } from "../services/whatsapp"
import { isUnderAlertCap } from "./alert-channel"
import { shouldDeliverPaid } from "./user-notification-prefs"
import { normalizeE164 } from "../lib/phone"
import { slugifyCity } from "./slug"
import { config } from "../config"
import { invalidateSavedSearchMatchesForProperty } from "./saved-search-matcher"

// Phase 6 (2026-09): 3-day recycle-bin auto-purge. Soft-deleted properties
// and services older than RETENTION_MS are permanently purged with the same
// semantics as the manual POST .../purge routes: claims survive nulled +
// stamped, polymorphic reviews removed, files unlinked if orphaned, purged
// slugs reserved, minimal *_PURGE tombstone kept. Best-effort per row — one
// bad row never blocks the rest. Runs in-process (no cPanel cron/shell).

export const PURGE_RETENTION_MS = 3 * 24 * 60 * 60 * 1000
const BATCH_SIZE = 50

// ---------------------------------------------------------------------------
// Timezone-aware day boundaries
//
// Day-boundary calculations (30/75/120-day availability ladder, inactive
// warning windows) previously used raw `Date` math in server-local time.
// The platform operates in Nairobi (UTC+3 / Africa/Nairobi), so wrap
// startOfDay/endOfDay in helpers that compute against a consistent timezone.
//
// `Intl.DateTimeFormat("en-CA", { timeZone })` yields ISO-like "YYYY-MM-DD"
// in the requested zone, which we rebuild as a UTC Date. Requires full ICU
// (Node ships it on cPanel). If ICU is ever minimal, this degrades to the
// host's local time — re-check after any host/Node change.
// ---------------------------------------------------------------------------
export const NAIROBI_TIME_ZONE = "Africa/Nairobi"

function zonedYearMonthDay(date: Date, timeZone: string = NAIROBI_TIME_ZONE): {
  year: number
  month: number
  day: number
} {
  const iso = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date)
  const [y, m, d] = iso.split("-").map((n) => Number(n))
  return { year: y, month: m, day: d }
}

export function startOfDayTz(date: Date, timeZone: string = NAIROBI_TIME_ZONE): Date {
  const { year, month, day } = zonedYearMonthDay(date, timeZone)
  return new Date(Date.UTC(year, month - 1, day))
}

export function endOfDayTz(date: Date, timeZone: string = NAIROBI_TIME_ZONE): Date {
  const start = startOfDayTz(date, timeZone)
  return new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1)
}

function unlinkFileIfOrphanDir(fileUrl: string, subdir: "properties" | "services", imageLists: string[][]): void {
  if (!fileUrl.startsWith(`/uploads/${subdir}/`)) return
  for (const list of imageLists) {
    if (list.includes(fileUrl)) return
  }
  try {
    const uploadsDir = getUploadsDir()
    const resolved = path.resolve(path.join(uploadsDir, fileUrl.replace(/^\/uploads\//, "")))
    const dir = path.resolve(path.join(uploadsDir, subdir))
    if (!resolved.startsWith(dir)) return
    if (fs.existsSync(resolved)) fs.unlinkSync(resolved)
    const ext = path.extname(resolved)
    const thumb = `${resolved.slice(0, -ext.length)}-thumb${ext}`
    if (fs.existsSync(thumb)) fs.unlinkSync(thumb)
  } catch {
    // best-effort
  }
}

async function sweepProperties(cutoff: Date): Promise<number> {
  const rows = await prisma.property.findMany({
    where: { deletedAt: { lte: cutoff } },
    take: BATCH_SIZE,
  })
  let purged = 0
  for (const row of rows) {
    try {
      const images = (Array.isArray(row.images) ? (row.images as unknown as string[]) : []) || []
      const coverImage = (row as unknown as { coverImage: string | null }).coverImage ?? null
      await prisma.$transaction(async (tx) => {
        const linkedClaims = await tx.paymentClaim.findMany({
          where: { propertyId: row.id },
          select: { id: true, agentNotes: true },
        })
        for (const claim of linkedClaims) {
          const stamp = `[Purged listing "${row.title}" (${row.city})]`
          await tx.paymentClaim.update({
            where: { id: claim.id },
            data: { agentNotes: claim.agentNotes ? `${claim.agentNotes}\n${stamp}` : stamp },
          })
        }
        await tx.review.deleteMany({ where: { targetType: "PROPERTY", targetId: row.id } })
        await tx.favorite.deleteMany({ where: { targetType: "PROPERTY", propertyId: row.id } })
        await tx.property.delete({ where: { id: row.id } })
        await invalidateSavedSearchMatchesForProperty(row.id)
        try {
          await tx.purgedSlug.create({ data: { slug: row.slug, listingType: "PROPERTY" } })
        } catch {
          // already reserved — idempotent
        }
        await tx.auditLog.create({
          data: {
            action: "PROPERTY_PURGE",
            entityType: "PROPERTY",
            entityId: row.id,
            newData: {
              titleHash: crypto.createHash("sha256").update(row.title).digest("hex"),
              autoPurged: true,
            } as unknown as Prisma.InputJsonValue,
          },
        })
      })
      const otherImages = (
        await prisma.property.findMany({ where: { id: { not: row.id } }, select: { images: true } })
      ).map((r) => ((r.images as unknown as string[]) || []).filter((u) => typeof u === "string"))
      for (const url of new Set([...images, coverImage].filter((u): u is string => typeof u === "string"))) {
        unlinkFileIfOrphanDir(url, "properties", otherImages)
      }
      if (row.agentId) {
        try {
          await prisma.notification.create({
            data: {
              userId: row.agentId,
              type: "SYSTEM",
              title: "Listing permanently deleted",
              message: `"${row.title}" was permanently deleted after the 3-day recycle bin expired. This cannot be undone. Backup copies expire with retention.`,
              link: "/dashboard/listings",
            },
          })
        } catch {}
      }
      purged += 1
    } catch (e) {
      console.error("[PURGE-SWEEP]", `property ${row.id}:`, e instanceof Error ? e.message : e)
    }
  }
  if (purged > 0) {
    try { await invalidateCache("properties", "properties:*") } catch {}
  }
  return purged
}

async function sweepServices(cutoff: Date): Promise<number> {
  const rows = await prisma.serviceListing.findMany({
    where: { deletedAt: { lte: cutoff } },
    take: BATCH_SIZE,
  })
  let purged = 0
  for (const row of rows) {
    try {
      const images = (Array.isArray(row.images) ? (row.images as unknown as string[]) : []) || []
      await prisma.$transaction(async (tx) => {
        await tx.review.deleteMany({ where: { targetType: "SERVICE_LISTING", targetId: row.id } })
        await tx.serviceListing.delete({ where: { id: row.id } })
        await tx.auditLog.create({
          data: {
            action: "SERVICE_PURGE",
            entityType: "SERVICE_LISTING",
            entityId: row.id,
            newData: {
              titleHash: crypto.createHash("sha256").update(row.title).digest("hex"),
              autoPurged: true,
            } as unknown as Prisma.InputJsonValue,
          },
        })
      })
      const otherImages = (
        await prisma.serviceListing.findMany({ where: { id: { not: row.id } }, select: { images: true } })
      ).map((r) => ((r.images as unknown as string[]) || []).filter((u) => typeof u === "string"))
      for (const url of new Set(images.filter((u): u is string => typeof u === "string"))) {
        unlinkFileIfOrphanDir(url, "services", otherImages)
      }
      try {
        await prisma.notification.create({
          data: {
            userId: row.userId,
            type: "SYSTEM",
            title: "Service permanently deleted",
            message: `"${row.title}" was permanently deleted after the 3-day recycle bin expired. This cannot be undone. Backup copies expire with retention.`,
            link: "/dashboard/services",
          },
        })
      } catch {}
      purged += 1
    } catch (e) {
      console.error("[PURGE-SWEEP]", `service ${row.id}:`, e instanceof Error ? e.message : e)
    }
  }
  if (purged > 0) {
    try { await invalidateCache("services", "services:*") } catch {}
  }
  return purged
}

async function expireFeatured(now: Date): Promise<number> {
  // Paid placement decays on `featuredUntil`, but the admin toggle only sets
  // `isFeatured` (routes/admin/properties.ts) — nothing clears it afterwards.
  // Reads already bound `featuredUntil: { gte: now }` so an expired row is never
  // publicly promoted, but the stale flag still misleads the admin UI and the
  // lifecycle "expiring soon" panel. Flip it off here, once per sweep.
  const { count } = await prisma.property.updateMany({
    where: { isFeatured: true, featuredUntil: { lt: now } },
    data: { isFeatured: false, featuredUntil: null },
  })
  if (count > 0) {
    console.log(`[PURGE-SWEEP] retired ${count} expired featured placement(s)`)
    try { await invalidateCache("properties", "properties:*") } catch {}
  }
  return count
}

/**
 * Load lifecycle policy from PlatformSettings (30s cache like notification policy).
 */
let lifecyclePolicyCache: { at: number; policy: Record<string, number> | null } | null = null
const LIFECYCLE_POLICY_TTL_MS = 30_000

async function getLifecyclePolicy(): Promise<{ checkDays?: number[]; escalationAfterUnconfirmedChecks?: number; archiveRetentionDays?: number; inactiveRetentionDays?: number; binRetentionDays?: number }> {
  const now = Date.now()
  if (lifecyclePolicyCache && now - lifecyclePolicyCache.at < LIFECYCLE_POLICY_TTL_MS) return lifecyclePolicyCache.policy ?? {}
  let policy: Record<string, number> | null = null
  try {
    const row = await prisma.platformSettings.findUnique({
      where: { id: "singleton" },
      select: { settings: true },
    })
    const settings = row?.settings as Record<string, unknown> | undefined
    policy = (settings?.lifecyclePolicy as Record<string, number>) ?? null
  } catch {}
  lifecyclePolicyCache = { at: now, policy: policy ?? {} }
  return (policy ?? {}) as { checkDays?: number[]; escalationAfterUnconfirmedChecks?: number; archiveRetentionDays?: number; inactiveRetentionDays?: number; binRetentionDays?: number }
}

export function clearLifecyclePolicyCache(): void {
  lifecyclePolicyCache = null
}

/**
 * Run availability check ladder: fires at 30, 75, 120 days after publish.
 * Resets on any owner/rep edit. After 3 unanswered → flags availabilityUnconfirmed.
 * Emails respect admin matrix + user prefs; WhatsApp opt-in + caps.
 * 7d/24h deletion warnings always send (bypass matrix).
 */
async function runAvailabilityChecks(now = new Date()): Promise<number> {
  const flag = await featureFlagStore.findByKey("listing_lifecycle_scheduler")
  if (!flag?.enabled) return 0

  const policy = await getLifecyclePolicy()
  const checkDays = (policy.checkDays as number[]) ?? [30, 75, 120]
  const escalationAfter = policy.escalationAfterUnconfirmedChecks ?? 3

  let checksSent = 0

  for (const day of checkDays) {
    const targetDate = new Date(now.getTime() - day * 24 * 60 * 60 * 1000)
    const startOfDay = startOfDayTz(targetDate)
    const endOfDay = endOfDayTz(targetDate)

    const properties = await prisma.property.findMany({
      where: {
        deletedAt: null,
        moderationStatus: "APPROVED",
        isPublished: true,
        status: "AVAILABLE",
        publishedAt: { gte: startOfDay, lte: endOfDay },
        OR: [
          { availabilityLastConfirmedAt: null },
          { availabilityLastConfirmedAt: { lt: startOfDay } },
        ],
      },
      select: {
        id: true,
        title: true,
        city: true,
        slug: true,
        propertyType: true,
        agentId: true,
        availabilityCheckCount: true,
        availabilityLastConfirmedAt: true,
        availabilityUnconfirmed: true,
        agent: { select: { id: true, email: true, phone: true, firstName: true, primaryUserType: true, userTypes: true } },
      },
    })

    for (const prop of properties) {
      const newCount = prop.availabilityCheckCount + 1
      await prisma.property.update({
        where: { id: prop.id },
        data: { availabilityCheckCount: newCount },
      })

      // Escalation after N unanswered checks
      if (newCount >= escalationAfter) {
        await prisma.property.update({
          where: { id: prop.id },
          data: { availabilityUnconfirmed: true },
        })
      }

      // Send check-in email (respects matrix + user prefs for LISTING_LIFECYCLE)
      if (prop.agent?.email) {
        const { sendListingCheckEmail } = await import("../services/email")
        const baseUrl = config.frontendUrl
        const listingUrl = `${baseUrl}/properties/${slugifyCity(prop.city)}/${prop.slug}`
        await sendListingCheckEmail({
          to: prop.agent.email,
          firstName: prop.agent.firstName || "Owner",
          title: prop.title,
          city: prop.city,
          yesUrl: `${config.frontendUrl}/api/properties/${prop.id}/availability?answer=yes&token=${generateAvailabilityToken(prop.id, "yes")}`,
          soldUrl: `${config.frontendUrl}/api/properties/${prop.id}/availability?answer=sold&token=${generateAvailabilityToken(prop.id, "sold")}`,
          reminder: day === checkDays[0] ? 1 : day === checkDays[1] ? 2 : 3,
          dashboardUrl: `${baseUrl}/dashboard/listings`,
        })
      }

      // WhatsApp check-in (opt-in + caps + new template)
      if (prop.agent?.phone) {
        const waId = normalizeE164(prop.agent.phone)
        if (waId) {
          const optedIn = await prisma.user.findUnique({ where: { id: prop.agent.id }, select: { notifyPriceDropWhatsApp: true } })
          if (optedIn?.notifyPriceDropWhatsApp && await isUnderAlertCap(prop.agent.id, "WHATSAPP")) {
            const agentUser = prop.agent
            await shouldDeliverPaid({ userId: prop.agent.id, user: agentUser, group: "LISTING_LIFECYCLE", channel: "whatsapp" })
            if (await isUnderAlertCap(prop.agent.id, "WHATSAPP")) {
              const yesUrl = `${config.frontendUrl}/api/properties/${prop.id}/availability?answer=yes&token=${generateAvailabilityToken(prop.id, "yes")}`
              const soldUrl = `${config.frontendUrl}/api/properties/${prop.id}/availability?answer=sold&token=${generateAvailabilityToken(prop.id, "sold")}`
              await sendWhatsApp(
                prop.agent.phone,
                "apl_check_listing",
                { body: [prop.title, prop.city], buttons: [{ text: "Yes, still available", url: yesUrl }, { text: "No, it's taken", url: soldUrl }] },
                { purpose: "LISTING_CHECK", userId: prop.agent.id },
              )
            }
          }
        }
      }

      checksSent++
    }
  }

  return checksSent
}

/**
 * Generate HMAC token for availability confirm links.
 */
function generateAvailabilityToken(propertyId: string, answer: "yes" | "sold"): string {
  const secret = config.lifecycleSigningSecret ?? config.jwt.accessSecret
  return crypto.createHmac("sha256", secret).update(`${propertyId}:${answer}`).digest("hex")
}

/**
 * Sweep sold/rented archive: purge properties SOLD/RENTED older than retention days.
 * Reuses the same purge transaction as sweepProperties (claims stamped, reviews wiped, files unlinked, slug reserved).
 */
async function sweepSoldArchive(now = new Date()): Promise<number> {
  const flag = await featureFlagStore.findByKey("listing_lifecycle_scheduler")
  if (!flag?.enabled) return 0

  const policy = await getLifecyclePolicy()
  const retentionDays = policy.archiveRetentionDays ?? 60
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000)

  const rows = await prisma.property.findMany({
    where: {
      status: { in: ["SOLD", "RENTED"] },
      soldAt: { lte: cutoff },
    },
    take: 50,
  })

  let purged = 0
  for (const row of rows) {
    try {
      const images = (Array.isArray(row.images) ? (row.images as unknown as string[]) : []) || []
      const coverImage = (row as unknown as { coverImage: string | null }).coverImage ?? null
      await prisma.$transaction(async (tx) => {
        const linkedClaims = await tx.paymentClaim.findMany({
          where: { propertyId: row.id },
          select: { id: true, agentNotes: true },
        })
        for (const claim of linkedClaims) {
          const stamp = `[Purged listing "${row.title}" (${row.city})]`
          await tx.paymentClaim.update({
            where: { id: claim.id },
            data: { agentNotes: claim.agentNotes ? `${claim.agentNotes}\n${stamp}` : stamp },
          })
        }
        await tx.review.deleteMany({ where: { targetType: "PROPERTY", targetId: row.id } })
        await tx.favorite.deleteMany({ where: { targetType: "PROPERTY", propertyId: row.id } })
        await tx.property.delete({ where: { id: row.id } })
        await invalidateSavedSearchMatchesForProperty(row.id)
        try {
          await tx.purgedSlug.create({ data: { slug: row.slug, listingType: "PROPERTY" } })
        } catch {}
        await tx.auditLog.create({
          data: {
            action: "PROPERTY_PURGE",
            entityType: "PROPERTY",
            entityId: row.id,
            newData: {
              titleHash: crypto.createHash("sha256").update(row.title).digest("hex"),
              autoPurged: true,
              reason: "archive_retention",
            } as unknown as Prisma.InputJsonValue,
          },
        })
      })
      const otherImages = (
        await prisma.property.findMany({ where: { id: { not: row.id } }, select: { images: true } })
      ).map((r) => ((r.images as unknown as string[]) || []).filter((u) => typeof u === "string"))
      for (const url of new Set([...images, coverImage].filter((u): u is string => typeof u === "string"))) {
        unlinkFileIfOrphanDir(url, "properties", otherImages)
      }
      purged++
    } catch (e) {
      console.error("[PURGE-SWEEP]", `archive property ${row.id}:`, e instanceof Error ? e.message : e)
    }
  }
  if (purged > 0) {
    try { await invalidateCache("properties", "properties:*") } catch {}
  }
  return purged
}

/**
 * Sweep inactive listings: purge isPublished=false older than retention days.
 * Sends 7-day and 24h warnings BEFORE purge (always send, bypass matrix).
 */
async function sweepInactive(now = new Date()): Promise<number> {
  const flag = await featureFlagStore.findByKey("listing_lifecycle_scheduler")
  if (!flag?.enabled) return 0

  const policy = await getLifecyclePolicy()
  const retentionDays = policy.inactiveRetentionDays ?? 30
  // Compute cutoffs from Nairobi midnight so day-boundary windows are
  // consistent regardless of the host's local timezone.
  const todayStart = startOfDayTz(now)
  const purgeCutoff = new Date(todayStart.getTime() - retentionDays * 24 * 60 * 60 * 1000)
  const warning7dCutoff = new Date(todayStart.getTime() - (retentionDays - 7) * 24 * 60 * 60 * 1000)
  const warning24hCutoff = new Date(todayStart.getTime() - (retentionDays - 1) * 24 * 60 * 60 * 1000)

  // Find inactive listings needing 7d or 24h warning (never sent before)
  const [needs7d, needs24h, toPurge] = await Promise.all([
    prisma.property.findMany({
      where: {
        deletedAt: null,
        isPublished: false,
        inactiveAt: { gte: warning7dCutoff, lte: new Date(warning7dCutoff.getTime() + 24 * 60 * 60 * 1000) },
      },
      select: { id: true, title: true,       agent: { select: { id: true, email: true, phone: true, phoneVerified: true, primaryUserType: true, userTypes: true, firstName: true } } },
    }),
    prisma.property.findMany({
      where: {
        deletedAt: null,
        isPublished: false,
        inactiveAt: { gte: warning24hCutoff, lte: new Date(warning24hCutoff.getTime() + 24 * 60 * 60 * 1000) },
      },
      select: { id: true, title: true,       agent: { select: { id: true, email: true, phone: true, phoneVerified: true, primaryUserType: true, userTypes: true, firstName: true } } },
    }),
    prisma.property.findMany({
      where: { deletedAt: null, isPublished: false, inactiveAt: { lte: purgeCutoff } },
      take: 50,
    }),
  ])

  // Send 7-day warnings (always send, bypass matrix)
  for (const prop of needs7d) {
    if (prop.agent?.email) {
      await sendInactivePurgeWarningEmail({
        to: prop.agent.email,
        firstName: prop.agent.firstName || "Owner",
        title: prop.title,
        daysLeft: 7,
        dashboardUrl: `${config.frontendUrl}/dashboard/listings`,
      })
    }
    // WhatsApp 7-day warning (opt-in + caps + master policy, best-effort).
    try {
      const owner = prop.agent
      if (!owner?.phone || !owner.phoneVerified) continue
      if (!(await shouldDeliverPaid({ userId: owner.id, user: owner, group: "LISTING_LIFECYCLE", channel: "whatsapp" }))) continue
      if (!(await isUnderAlertCap(owner.id, "WHATSAPP"))) continue
      await sendWhatsApp(
        owner.phone,
        "apl_inactive_purge_warning",
        { body: [prop.title, 7], url: `${config.frontendUrl}/dashboard/listings` },
        { purpose: "LISTING_LIFECYCLE_ALERT", userId: owner.id },
      )
    } catch { /* best-effort per user */ }
  }

  // Send 24h warnings
  for (const prop of needs24h) {
    if (prop.agent?.email) {
      await sendInactivePurgeWarningEmail({
        to: prop.agent.email,
        firstName: prop.agent.firstName || "Owner",
        title: prop.title,
        daysLeft: 1,
        dashboardUrl: `${config.frontendUrl}/dashboard/listings`,
      })
    }
    // WhatsApp 24-hour warning (opt-in + caps + master policy, best-effort).
    try {
      const owner = prop.agent
      if (!owner?.phone || !owner.phoneVerified) continue
      if (!(await shouldDeliverPaid({ userId: owner.id, user: owner, group: "LISTING_LIFECYCLE", channel: "whatsapp" }))) continue
      if (!(await isUnderAlertCap(owner.id, "WHATSAPP"))) continue
      await sendWhatsApp(
        owner.phone,
        "apl_inactive_purge_warning",
        { body: [prop.title, 1], url: `${config.frontendUrl}/dashboard/listings` },
        { purpose: "LISTING_LIFECYCLE_ALERT", userId: owner.id },
      )
    } catch { /* best-effort per user */ }
  }

  // Purge expired inactive listings
  let purged = 0
  for (const row of toPurge) {
    try {
      const rowImages = (Array.isArray(row.images) ? (row.images as unknown as string[]) : []) || []
      const rowCoverImage = (row as unknown as { coverImage: string | null }).coverImage ?? null
      await prisma.$transaction(async (tx) => {
        const linkedClaims = await tx.paymentClaim.findMany({
          where: { propertyId: row.id },
          select: { id: true, agentNotes: true },
        })
        for (const claim of linkedClaims) {
          const stamp = `[Purged listing "${row.title}" (${row.city})]`
          await tx.paymentClaim.update({
            where: { id: claim.id },
            data: { agentNotes: claim.agentNotes ? `${claim.agentNotes}\n${stamp}` : stamp },
          })
        }
        await tx.review.deleteMany({ where: { targetType: "PROPERTY", targetId: row.id } })
        await tx.favorite.deleteMany({ where: { targetType: "PROPERTY", propertyId: row.id } })
        await tx.property.delete({ where: { id: row.id } })
        await invalidateSavedSearchMatchesForProperty(row.id)
        try {
          await tx.purgedSlug.create({ data: { slug: row.slug, listingType: "PROPERTY" } })
        } catch {}
        await tx.auditLog.create({
          data: {
            action: "PROPERTY_PURGE",
            entityType: "PROPERTY",
            entityId: row.id,
            newData: {
              titleHash: crypto.createHash("sha256").update(row.title).digest("hex"),
              autoPurged: true,
              reason: "inactive_retention",
            } as unknown as Prisma.InputJsonValue,
          },
        })
      })
      const otherImages = (
        await prisma.property.findMany({ where: { id: { not: row.id } }, select: { images: true } })
      ).map((r) => ((r.images as unknown as string[]) || []).filter((u) => typeof u === "string"))
      for (const url of new Set([...rowImages, rowCoverImage].filter((u): u is string => typeof u === "string"))) {
        unlinkFileIfOrphanDir(url, "properties", otherImages)
      }
      purged++
    } catch (e) {
      console.error("[PURGE-SWEEP]", `inactive property ${row.id}:`, e instanceof Error ? e.message : e)
    }
  }
  if (purged > 0) {
    try { await invalidateCache("properties", "properties:*") } catch {}
  }
  return purged
}

/**
 * Auto-expire listings whose `expiresAt` has passed. Marks APPROVED +
 * isPublished properties as moderationStatus=EXPIRED, isPublished=false.
 * Does NOT delete — just expires/hides.
 */
async function expireListingsByDate(now = new Date()): Promise<number> {
  const { count } = await prisma.property.updateMany({
    where: {
      deletedAt: null,
      expiresAt: { lte: now },
      moderationStatus: "APPROVED",
      isPublished: true,
    },
    data: { moderationStatus: "EXPIRED", isPublished: false },
  })
  if (count > 0) {
    console.log(`[PURGE-SWEEP] expired ${count} listing(s) by expiresAt`)
    try { await invalidateCache("properties", "properties:*") } catch {}
  }
  return count
}

export async function runPurgeSweep(now = new Date()): Promise<{ properties: number; services: number; featuredExpired: number; checksSent: number; archivePurged: number; inactivePurged: number; expiredCount: number }> {
  const cutoff = new Date(now.getTime() - PURGE_RETENTION_MS)
  const [properties, services, featuredExpired, checksSent, archivePurged, inactivePurged, expiredCount] = await Promise.all([
    sweepProperties(cutoff),
    sweepServices(cutoff),
    expireFeatured(now),
    runAvailabilityChecks(now),
    sweepSoldArchive(now),
    sweepInactive(now),
    expireListingsByDate(now),
  ])
  if (properties > 0 || services > 0) {
    console.log(`[PURGE-SWEEP] auto-purged ${properties} properties, ${services} services`)
  }
  if (checksSent > 0 || archivePurged > 0 || inactivePurged > 0 || expiredCount > 0) {
    console.log(`[PURGE-SWEEP] checks sent: ${checksSent}, archive purged: ${archivePurged}, inactive purged: ${inactivePurged}, expired: ${expiredCount}`)
  }
  return { properties, services, featuredExpired, checksSent, archivePurged, inactivePurged, expiredCount }
}

export function startPurgeScheduler(intervalMs = 6 * 60 * 60 * 1000): NodeJS.Timeout {
  // Deferred first run so boot never blocks on the sweep.
  setTimeout(() => {
    runPurgeSweep().catch((e) => console.error("[PURGE-SWEEP]", "run failed:", e instanceof Error ? e.message : e))
  }, 60 * 1000)
  return setInterval(() => {
    runPurgeSweep().catch((e) => console.error("[PURGE-SWEEP]", "run failed:", e instanceof Error ? e.message : e))
  }, intervalMs)
}
