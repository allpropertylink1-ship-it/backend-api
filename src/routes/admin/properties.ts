import { Router, Request, Response } from "express"
import * as crypto from "crypto"
import * as fs from "fs"
import * as path from "path"
import { prisma } from "../../lib/prisma"
import { Prisma } from "@prisma/client"
import { requireAdmin } from "../../middleware/admin"
import { requirePermission } from "../../middleware/permission"
import { createNotification } from "../../services/notification"
import { sendMemberVerdictEmail } from "../../services/email"
import { shouldDeliverPaid } from "../../lib/user-notification-prefs"
import { invalidateCache } from "../../lib/cache-invalidate"
import {
  stripNul,
  PROPERTY_TYPE_VALUES,
  LISTING_PURPOSE_VALUES,
  MODERATION_STATUS_VALUES,
} from "../../lib/property-filters"
import { getUploadsDir } from "../../lib/uploads"
import { config } from "../../config"
import {
  autoShareApprovedProperties,
  defaultSharePlatforms,
  drainQueue,
  enqueueShareJob,
  parsePlatforms,
  platformLabel,
  removeMetaPostsForProperty,
  syncMetaAfterPropertyEdit,
  type SocialPlatform,
} from "../../services/meta-queue"
import { getMetaHealth } from "../../services/meta-social"
import { tiktokReady } from "../../services/tiktok-social"

const router = Router()

/** Best-effort listing-verdict email to the owner (gated: admin matrix ∧ user prefs). */
async function emailListingVerdict(
  property: { agentId: string | null; title: string },
  approved: boolean,
  reason?: string | null,
): Promise<void> {
  if (!property.agentId) return
  try {
    const owner = await prisma.user.findUnique({
      where: { id: property.agentId },
      select: { id: true, email: true, primaryUserType: true, userTypes: true },
    })
    if (!owner?.email) return
    if (!(await shouldDeliverPaid({ userId: owner.id, user: owner, group: "LISTING_LIFECYCLE", channel: "email" }))) return
    await sendMemberVerdictEmail({
      to: owner.email,
      headline: approved ? "Your listing was approved" : "Your listing was not approved",
      body: approved
        ? `Your listing "${property.title}" has been approved and published.`
        : reason
          ? `Your listing "${property.title}" was rejected: ${reason}`
          : `Your listing "${property.title}" was rejected.`,
      link: `${config.frontendUrl}/dashboard/listings`,
      ctaLabel: "View my listings",
    })
  } catch (e) {
    console.error("[ADMIN/PROPERTIES]", "Listing-verdict email error:", e instanceof Error ? e.message : e)
  }
}

async function unlinkAdminFileIfOrphan(fileUrl: string | null | undefined, excludeId: string): Promise<void> {
  if (!fileUrl || typeof fileUrl !== "string" || !fileUrl.startsWith("/uploads/properties/")) return
  try {
    const referencedCover = await prisma.property.findFirst({
      where: { id: { not: excludeId }, coverImage: fileUrl },
      select: { id: true },
    })
    if (referencedCover) return
    const candidates = await prisma.property.findMany({
      where: { id: { not: excludeId } },
      select: { images: true },
    })
    for (const row of candidates) {
      const imgs = (row.images as unknown as string[]) || []
      if (Array.isArray(imgs) && imgs.includes(fileUrl)) return
    }
    const uploadsDir = getUploadsDir()
    const relative = fileUrl.replace(/^\/uploads\//, "")
    const filePath = path.join(uploadsDir, relative)
    const resolved = path.resolve(filePath)
    const propertiesDir = path.resolve(path.join(uploadsDir, "properties"))
    if (!resolved.startsWith(propertiesDir)) return
    try { if (fs.existsSync(resolved)) fs.unlinkSync(resolved) } catch {}
    const ext = path.extname(resolved)
    const baseWithoutExt = resolved.slice(0, -ext.length)
    const thumb = `${baseWithoutExt}-thumb${ext}`
    try { if (fs.existsSync(thumb)) fs.unlinkSync(thumb) } catch {}
    const altExt = ext === ".webp" ? ".jpg" : ext === ".jpg" ? ".webp" : null
    if (altExt) {
      const altThumb = `${baseWithoutExt}-thumb${altExt}`
      try { if (fs.existsSync(altThumb)) fs.unlinkSync(altThumb) } catch {}
    }
  } catch {
    // best-effort never fail
  }
}

async function purgePropertyById(propertyId: string, adminId: string, adminEmail: string | undefined, ip: string | undefined): Promise<{ title: string; agentId: string | null; city: string }> {
  const existing = await prisma.property.findUnique({ where: { id: propertyId } })
  if (!existing) throw Object.assign(new Error("Property not found"), { status: 404 })

  // Remove Facebook/Instagram posts before the row (and its meta_posts) go away.
  await removeMetaPostsForProperty(propertyId)

  const images = (Array.isArray(existing.images) ? (existing.images as unknown as string[]) : []) || []
  const coverImage = (existing as unknown as { coverImage: string | null }).coverImage ?? null
  const imageCount = images.length + (coverImage && !images.includes(coverImage) ? 1 : 0)

  await prisma.$transaction(async (tx) => {
    await tx.review.deleteMany({ where: { targetType: "PROPERTY", targetId: propertyId } })
    await tx.property.delete({ where: { id: propertyId } })
    try {
      await tx.purgedSlug.create({ data: { slug: existing.slug, listingType: "PROPERTY" } })
    } catch {
      // already reserved — idempotent
    }
    await tx.auditLog.create({
      data: {
        action: "PROPERTY_PURGE",
        entityType: "PROPERTY",
        entityId: propertyId,
        newData: {
          titleHash: crypto.createHash("sha256").update(existing.title).digest("hex"),
          imageCount,
          purgedBy: adminId,
          purgedByEmail: adminEmail,
          isAdmin: true,
        } as unknown as Prisma.InputJsonValue,
        ipAddress: ip || null,
      },
    })
  })

  try {
    const urls = Array.from(new Set([...images, coverImage].filter((u): u is string => typeof u === "string")))
    for (const url of urls) {
      try { await unlinkAdminFileIfOrphan(url, propertyId) } catch {}
    }
  } catch {}

  return { title: existing.title, agentId: existing.agentId, city: existing.city }
}

router.get("/", requireAdmin, requirePermission("properties", "read"), async (req: Request, res: Response) => {
  try {
    // Express query values can be arrays or objects (e.g. ?search=a&search=b).
    // Coerce to a plain string, strip NUL bytes, then validate enum/number values
    // so malformed input returns 400 instead of a database error (500).
    const queryText = (value: unknown): string => {
      const raw = Array.isArray(value) ? value[0] : value
      return stripNul(raw)
    }
    const search = queryText(req.query.search)
    const status = queryText(req.query.status).toUpperCase()
    const type = queryText(req.query.type).toUpperCase()
    const listingPurpose = queryText(req.query.listingPurpose).toUpperCase()
    const city = queryText(req.query.city)
    const rawPage = queryText(req.query.page)
    const rawLimit = queryText(req.query.limit)

    if (status && !(MODERATION_STATUS_VALUES as readonly string[]).includes(status)) {
      res.status(400).json({ error: `Invalid filter "status". Use one of: ${MODERATION_STATUS_VALUES.join(", ")}.` })
      return
    }
    if (type && !(PROPERTY_TYPE_VALUES as readonly string[]).includes(type)) {
      res.status(400).json({ error: `Invalid filter "type". Use one of: ${PROPERTY_TYPE_VALUES.join(", ")}.` })
      return
    }
    if (listingPurpose && !(LISTING_PURPOSE_VALUES as readonly string[]).includes(listingPurpose)) {
      res.status(400).json({ error: `Invalid filter "listingPurpose". Use one of: ${LISTING_PURPOSE_VALUES.join(", ")}.` })
      return
    }
    const pageNum = rawPage ? Number(rawPage) : 1
    if (!Number.isFinite(pageNum) || !Number.isInteger(pageNum) || pageNum < 1) {
      res.status(400).json({ error: "Invalid filter \"page\": must be a positive whole number." })
      return
    }
    const limitNum = rawLimit ? Number(rawLimit) : 20
    if (!Number.isFinite(limitNum) || !Number.isInteger(limitNum) || limitNum < 1) {
      res.status(400).json({ error: "Invalid filter \"limit\": must be a positive whole number." })
      return
    }
    const page = pageNum
    const limit = Math.min(100, limitNum)

    const where: Record<string, unknown> = { deletedAt: queryText(req.query.deleted) === "1" ? { not: null } : null }
    if (search) where.OR = [{ title: { contains: search, mode: "insensitive" } }, { description: { contains: search, mode: "insensitive" } }, { address: { contains: search, mode: "insensitive" } }]
    if (status) where.moderationStatus = status
    if (type) where.propertyType = type
    if (listingPurpose) where.listingPurpose = listingPurpose
    if (city) where.city = { equals: city, mode: "insensitive" }
    const metaStatus = queryText(req.query.metaStatus)
    if (metaStatus === "shared") where.metaPosts = { some: {} }
    else if (metaStatus === "unshared") where.metaPosts = { none: {} }

    const [properties, total, cities] = await Promise.all([
      prisma.property.findMany({
        where: where as any, orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit,
        select: { id: true, slug: true, title: true, description: true, price: true, currency: true, pricePeriod: true, propertyType: true, listingPurpose: true, subType: true, status: true, moderationStatus: true, address: true, city: true, region: true, country: true, bedrooms: true, bathrooms: true, area: true, plotSize: true, plotSizeUnit: true, features: true, isPublished: true, isFeatured: true, viewCount: true, createdAt: true, updatedAt: true, publishedAt: true, deletedAt: true, images: true, coverImage: true, hasMultipleUnits: true, unitMixDescription: true, units: { select: { id: true, configuration: true, label: true, bedrooms: true, bathrooms: true, area: true, price: true, pricePeriod: true, listingPurpose: true, availableUnits: true, status: true } }, agent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatar: true } }, metaPosts: { select: { id: true, platform: true, postId: true, postUrl: true, createdAt: true }, orderBy: { createdAt: "desc" } }, metaShareJobs: { select: { id: true, status: true, message: true, platforms: true, results: true, createdAt: true, finishedAt: true }, orderBy: { createdAt: "desc" }, take: 1 } },
      }),
      prisma.property.count({ where: where as any }),
      prisma.property.findMany({ where: { deletedAt: null }, select: { city: true }, distinct: ["city"], orderBy: { city: "asc" } }),
    ])

    // Contact-button clicks per listing (Call / WhatsApp) for this page.
    const ids = properties.map((p) => p.id)
    const clickRows = ids.length
      ? await prisma.clickLog.groupBy({
          by: ["targetId", "clickType"],
          where: {
            targetType: "PROPERTY",
            targetId: { in: ids },
            clickType: { in: ["PHONE", "WHATSAPP"] },
          },
          _count: { _all: true },
        })
      : []
    const clicksByTarget = new Map<string, { phone: number; whatsapp: number }>()
    for (const row of clickRows) {
      const entry = clicksByTarget.get(row.targetId) ?? { phone: 0, whatsapp: 0 }
      if (row.clickType === "PHONE") entry.phone = row._count._all
      if (row.clickType === "WHATSAPP") entry.whatsapp = row._count._all
      clicksByTarget.set(row.targetId, entry)
    }
    const propertiesWithClicks = properties.map((p) => ({
      ...p,
      clickCounts: clicksByTarget.get(p.id) ?? { phone: 0, whatsapp: 0 },
    }))

    res.json({ properties: propertiesWithClicks, cities: cities.map((c) => c.city).filter(Boolean), pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Admin properties list error:", error instanceof Error ? error.message : error)
    if (error instanceof Prisma.PrismaClientValidationError) {
      res.status(400).json({ error: "Invalid search filter value. Check the search parameters and try again." })
      return
    }
    res.status(500).json({ error: "Internal server error" })
  }
})

/** Token and account health for Facebook/Instagram posting. Cached for 10 minutes. */
router.get("/meta-health", requireAdmin, requirePermission("properties", "read"), async (_req: Request, res: Response) => {
  try {
    const health = await getMetaHealth()
    res.json({ ...health, tiktokConnected: tiktokReady() })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Meta health error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Could not check Meta connection" })
  }
})

/** Recent organic social share jobs (newest first) for the admin panel. */
router.get("/meta-jobs", requireAdmin, requirePermission("properties", "read"), async (req: Request, res: Response) => {
  try {
    const id = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined
    const active = req.query.active === "1"
    const jobs = await prisma.metaShareJob.findMany({
      where: {
        ...(id ? { propertyId: id } : {}),
        ...(active ? { status: { in: ["QUEUED", "POSTING"] } } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    })
    res.json({ jobs })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Meta jobs list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", requireAdmin, requirePermission("properties", "read"), async (req: Request, res: Response) => {
  try {
    const property = await prisma.property.findUnique({
      where: { id: String(req.params.id) },
      include: {
        agent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatar: true, companyName: true } },
        units: { orderBy: { createdAt: "asc" } },
      },
    })
    if (!property) { res.status(404).json({ error: "Property not found" }); return }
    res.json({ property })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Property detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", requireAdmin, requirePermission("properties", "write"), async (req: Request, res: Response) => {
  try {
    const property = await prisma.property.findUnique({ where: { id: String(req.params.id) } })
    if (!property) { res.status(404).json({ error: "Property not found" }); return }

    const data: Record<string, unknown> = {}
    if (req.body.moderationStatus) {
      data.moderationStatus = req.body.moderationStatus
      data.reviewedAt = new Date()
      data.reviewedBy = req.adminId
      if (req.body.moderationStatus === "APPROVED") { data.isPublished = true; data.publishedAt = property.publishedAt || new Date() }
    }
    if (req.body.rejectionReason) data.rejectionReason = req.body.rejectionReason
    if (typeof req.body.isPublished === "boolean") data.isPublished = req.body.isPublished
    if (typeof req.body.isFeatured === "boolean") { data.isFeatured = req.body.isFeatured; data.featuredUntil = req.body.isFeatured ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) : null }
    if (Array.isArray(req.body.images)) {
      if (req.body.images.length > 10) { res.status(400).json({ error: "Maximum 10 images allowed" }); return }
      data.images = req.body.images
    }
    if (typeof req.body.coverImage === "string" && req.body.coverImage.trim().length > 0) {
      data.coverImage = req.body.coverImage.trim()
    }
    if (data.coverImage && data.images && Array.isArray(data.images) && !(data.images as string[]).includes(data.coverImage as string)) {
      res.status(400).json({ error: "Cover photo must be one of the uploaded images" }); return
    }
    if (data.coverImage && !data.images) {
      const effectiveImages = (property.images as unknown as string[]) || []
      if (!effectiveImages.includes(data.coverImage as string)) {
        res.status(400).json({ error: "Cover photo must be one of the uploaded images" }); return
      }
    }

    await prisma.property.update({ where: { id: String(req.params.id) }, data })
    await invalidateCache("properties", "properties:*")

    if (property.agentId && req.body.moderationStatus === "APPROVED") {
      await createNotification({ userId: property.agentId, title: "Property Approved", message: `Your listing "${property.title}" has been approved and published.`, type: "LISTING_APPROVED", link: "/dashboard/listings" })
      await emailListingVerdict(property, true)
    }

    // Social sync: auto-post on a new approval, update posts after an edit,
    // and remove posts when the listing is unpublished or rejected.
    if (req.body.moderationStatus === "APPROVED" && property.moderationStatus !== "APPROVED") {
      await autoShareApprovedProperties([{ id: property.id, title: property.title }])
    }
    if (req.body.isPublished === false || req.body.moderationStatus === "REJECTED") {
      await removeMetaPostsForProperty(property.id)
      // Remove any job still waiting for this listing.
      await prisma.metaShareJob.updateMany({
        where: { propertyId: property.id, status: { in: ["QUEUED", "POSTING"] } },
        data: { status: "FAILED", message: "Listing was unpublished or rejected before sharing", finishedAt: new Date() },
      })
    }
    if (req.body.coverImage !== undefined || req.body.images !== undefined) {
      void syncMetaAfterPropertyEdit(property.id)
    }
    if (property.agentId && req.body.moderationStatus === "REJECTED") {
      await createNotification({ userId: property.agentId, title: "Property Rejected", message: `Your listing "${property.title}" was rejected. Reason: ${req.body.rejectionReason || "N/A"}`, type: "LISTING_REJECTED", link: "/dashboard/listings" })
      await emailListingVerdict(property, false, req.body.rejectionReason ?? null)
    }

    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Admin property update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/bulk", requireAdmin, requirePermission("properties", "write"), async (req: Request, res: Response) => {
  try {
    const { ids, action } = req.body as { ids?: string[]; action?: string; confirmAll?: boolean }
    if (!ids?.length || !action) { res.status(400).json({ error: "ids and action are required" }); return }

    switch (action) {
      case "delete":
        await prisma.property.updateMany({ where: { id: { in: ids }, deletedAt: null }, data: { deletedAt: new Date() } })
        for (const id of ids) await removeMetaPostsForProperty(id)
        break
      case "restore":
        await prisma.property.updateMany({ where: { id: { in: ids }, deletedAt: { not: null } }, data: { deletedAt: null } })
        break
      case "purge": {
        // Irreversible bulk purge — requires explicit confirmAll, no per-row
        // title check is possible in bulk. Prefer single purge for care.
        if ((req.body as { confirmAll?: boolean }).confirmAll !== true) {
          res.status(400).json({ error: "confirmAll: true is required for bulk purge" })
          return
        }
        let purged = 0
        for (const id of ids) {
          try {
            const snapshot = await purgePropertyById(id, req.adminId!, req.adminEmail, req.ip)
            if (snapshot.agentId) {
              try {
                await createNotification({ userId: snapshot.agentId, title: "Listing permanently deleted", message: `"${snapshot.title}" was permanently deleted by an administrator. This cannot be undone. Backup copies expire with retention.`, type: "SYSTEM", link: "/dashboard/listings" })
              } catch {}
            }
            purged += 1
          } catch (e) {
            if ((e as { status?: number }).status === 404) continue
            throw e
          }
        }
        await invalidateCache("properties", "properties:*")
        res.json({ success: true, affected: purged })
        return
      }
      case "approve": {
        const newlyApproved = await prisma.property.findMany({
          where: { id: { in: ids }, deletedAt: null, moderationStatus: { not: "APPROVED" } },
          select: { id: true, title: true },
        })
        await prisma.property.updateMany({ where: { id: { in: ids } }, data: { moderationStatus: "APPROVED", isPublished: true, reviewedAt: new Date() } })
        await autoShareApprovedProperties(newlyApproved)
        break
      }
      case "reject":
        await prisma.property.updateMany({ where: { id: { in: ids } }, data: { moderationStatus: "REJECTED", reviewedAt: new Date() } })
        for (const id of ids) await removeMetaPostsForProperty(id)
        break
      case "share-meta": {
        // Queue many listings at once. The worker posts them one by one and
        // keeps the Instagram daily limit safe. Already-posted platforms are
        // skipped unless force is true.
        const force = (req.body as { force?: boolean }).force === true
        const requested = parsePlatforms((req.body as { platforms?: unknown }).platforms)
        const platforms: SocialPlatform[] = requested && requested.length > 0
          ? requested
          : defaultSharePlatforms()
        const rows = await prisma.property.findMany({
          where: { id: { in: ids }, deletedAt: null },
          select: { id: true, title: true },
        })
        let queued = 0
        let alreadyQueued = 0
        let alreadyShared = 0
        for (const row of rows) {
          const r = await enqueueShareJob(row, platforms, force)
          if (r.queued) queued += 1
          else if (r.reason === "already_queued") alreadyQueued += 1
          else if (r.reason === "already_shared") alreadyShared += 1
        }
        if (queued > 0) void drainQueue()
        res.json({
          success: true,
          queued,
          alreadyQueued,
          alreadyShared,
          affected: queued,
          message: `${queued} listing${queued === 1 ? "" : "s"} queued for sharing` +
            (alreadyQueued ? `, ${alreadyQueued} already queued` : "") +
            (alreadyShared ? `, ${alreadyShared} already shared` : "") + ".",
        })
        return
      }
      case "publish":
        await prisma.property.updateMany({ where: { id: { in: ids } }, data: { isPublished: true } })
        break
      case "unpublish":
        await prisma.property.updateMany({ where: { id: { in: ids } }, data: { isPublished: false } })
        for (const id of ids) await removeMetaPostsForProperty(id)
        break
      default:
        res.status(400).json({ error: `Unknown action: ${action}` }); return
    }

    await invalidateCache("properties", "properties:*")

    res.json({ success: true, affected: ids.length })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Bulk action error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/restore", requireAdmin, requirePermission("properties", "write"), async (req: Request, res: Response) => {
  try {
    const property = await prisma.property.findUnique({ where: { id: String(req.params.id) } })
    if (!property || !property.deletedAt) { res.status(404).json({ error: "Deleted property not found" }); return }
    await prisma.property.update({ where: { id: property.id }, data: { deletedAt: null } })
    await invalidateCache("properties", "properties:*")
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Restore error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/purge", requireAdmin, requirePermission("properties", "write"), async (req: Request, res: Response) => {
  try {
    const propertyId = String(req.params.id)
    const confirmTitle = (req.body as Record<string, unknown>)?.confirmTitle
    const existing = await prisma.property.findUnique({ where: { id: propertyId } })
    if (!existing) { res.status(404).json({ error: "Property not found" }); return }
    if (typeof confirmTitle !== "string" || confirmTitle !== existing.title) {
      res.status(400).json({ error: "confirmTitle must exactly match the listing title" })
      return
    }
    const snapshot = await purgePropertyById(propertyId, req.adminId!, req.adminEmail, req.ip)
    await invalidateCache("properties", "properties:*")
    if (snapshot.agentId) {
      try {
        await createNotification({ userId: snapshot.agentId, title: "Listing permanently deleted", message: `"${snapshot.title}" was permanently deleted by an administrator. This cannot be undone. Backup copies expire with retention.`, type: "SYSTEM", link: "/dashboard/listings" })
      } catch {}
    }
    res.json({ success: true })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Purge error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/**
 * Remove old Facebook/Instagram posts for a listing on demand.
 * The local meta_posts rows are removed only after Meta accepts the delete.
 */
router.delete("/:id/share-meta", requireAdmin, requirePermission("properties", "write"), async (req: Request, res: Response) => {
  try {
    const propertyId = String(req.params.id)
    const property = await prisma.property.findUnique({ where: { id: propertyId }, select: { id: true } })
    if (!property) { res.status(404).json({ error: "Property not found" }); return }
    const where = { propertyId, platform: { in: ["FACEBOOK", "INSTAGRAM"] } }
    const before = await prisma.metaPost.count({ where })
    await removeMetaPostsForProperty(propertyId)
    const remaining = await prisma.metaPost.count({ where })
    const removed = Math.max(0, before - remaining)
    res.json({
      success: true,
      removed,
      remaining,
      message: remaining === 0 ? `Removed ${removed} social post${removed === 1 ? "" : "s"}.` : `Removed ${removed}. ${remaining} post record(s) still stored because Meta did not accept the delete.`,
    })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Remove share-meta error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

/**
 * Queue an organic social share (Facebook + Instagram, plus TikTok when
 * connected). Always answers at once; the queue worker does the posting.
 * The per-platform duplicate guard lets a partially posted listing fill in
 * the missing platform without force.
 */
router.post("/:id/share-meta", requireAdmin, requirePermission("properties", "write"), async (req: Request, res: Response) => {
  try {
    const property = await prisma.property.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, title: true },
    })
    if (!property) { res.status(404).json({ error: "Property not found" }); return }

    const body = (req.body ?? {}) as { force?: boolean; platforms?: unknown; scheduledAt?: unknown; caption?: unknown }
    const force = body.force === true
    const requested = parsePlatforms(body.platforms)
    const platforms: SocialPlatform[] = requested && requested.length > 0
      ? requested
      : defaultSharePlatforms()

    // Optional start time. Empty or missing = post now.
    let scheduledAt: Date | null = null
    if (typeof body.scheduledAt === "string" && body.scheduledAt.trim()) {
      const when = new Date(body.scheduledAt)
      if (Number.isNaN(when.getTime())) {
        res.status(400).json({ error: "Invalid schedule time" })
        return
      }
      scheduledAt = when
    }
    const caption = typeof body.caption === "string" ? body.caption.trim().slice(0, 4000) : ""

    const result = await enqueueShareJob(property, platforms, force, {
      scheduledAt,
      captionOverride: caption || null,
    })

    if (!result.queued) {
      if (result.reason === "already_queued") {
        res.status(202).json({
          success: true,
          queued: true,
          jobId: result.jobId,
          message: "This listing is already queued for sharing. It will post shortly.",
        })
        return
      }
      const existing = await prisma.metaPost.findFirst({
        where: { propertyId: property.id },
        orderBy: { createdAt: "desc" },
        select: { platform: true, postUrl: true, createdAt: true },
      })
      res.status(409).json({
        error: "This listing was already shared to Meta. Re-share explicitly to post again.",
        alreadyShared: true,
        platform: existing?.platform,
        postUrl: existing?.postUrl,
        createdAt: existing?.createdAt,
      })
      return
    }

    void drainQueue()

    res.status(202).json({
      success: true,
      queued: true,
      jobId: result.jobId,
      scheduledAt: scheduledAt ? scheduledAt.toISOString() : null,
      message: scheduledAt
        ? `Scheduled for ${result.platforms.map(platformLabel).join(" + ")} at ${scheduledAt.toLocaleString("en-GB", { timeZone: "Africa/Nairobi" })} (Kenya time).`
        : `Queued for ${result.platforms.map(platformLabel).join(" + ")}. The list will show the result when it finishes.`,
    })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Share-meta error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
