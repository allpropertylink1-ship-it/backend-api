import * as crypto from "crypto"
import * as fs from "fs"
import * as path from "path"
import { prisma } from "./prisma"
import { Prisma } from "@prisma/client"
import { invalidateCache } from "./cache-invalidate"
import { getUploadsDir } from "./uploads"

// Phase 6 (2026-09): 3-day recycle-bin auto-purge. Soft-deleted properties
// and services older than RETENTION_MS are permanently purged with the same
// semantics as the manual POST .../purge routes: claims survive nulled +
// stamped, polymorphic reviews removed, files unlinked if orphaned, purged
// slugs reserved, minimal *_PURGE tombstone kept. Best-effort per row — one
// bad row never blocks the rest. Runs in-process (no cPanel cron/shell).

export const PURGE_RETENTION_MS = 3 * 24 * 60 * 60 * 1000
const BATCH_SIZE = 50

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
        await tx.property.delete({ where: { id: row.id } })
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

export async function runPurgeSweep(now = new Date()): Promise<{ properties: number; services: number; featuredExpired: number }> {
  const cutoff = new Date(now.getTime() - PURGE_RETENTION_MS)
  const [properties, services, featuredExpired] = await Promise.all([
    sweepProperties(cutoff),
    sweepServices(cutoff),
    expireFeatured(now),
  ])
  if (properties > 0 || services > 0) {
    console.log(`[PURGE-SWEEP] auto-purged ${properties} properties, ${services} services`)
  }
  return { properties, services, featuredExpired }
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
