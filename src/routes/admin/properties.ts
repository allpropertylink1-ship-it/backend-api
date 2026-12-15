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
import { shareListingToMetaAll } from "../../services/meta-social"
import { shareListingToTikTok, tiktokReady } from "../../services/tiktok-social"
import { notifyListingSharedMeta } from "../../lib/listing-notifications"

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
        select: { id: true, slug: true, title: true, description: true, price: true, currency: true, pricePeriod: true, propertyType: true, listingPurpose: true, subType: true, status: true, moderationStatus: true, address: true, city: true, region: true, country: true, bedrooms: true, bathrooms: true, area: true, plotSize: true, plotSizeUnit: true, features: true, isPublished: true, isFeatured: true, viewCount: true, createdAt: true, updatedAt: true, publishedAt: true, deletedAt: true, images: true, coverImage: true, hasMultipleUnits: true, unitMixDescription: true, units: { select: { id: true, configuration: true, label: true, bedrooms: true, bathrooms: true, area: true, price: true, pricePeriod: true, listingPurpose: true, availableUnits: true, status: true } }, agent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatar: true } }, metaPosts: { select: { id: true, platform: true, postId: true, postUrl: true, createdAt: true }, orderBy: { createdAt: "desc" } } },
      }),
      prisma.property.count({ where: where as any }),
      prisma.property.findMany({ where: { deletedAt: null }, select: { city: true }, distinct: ["city"], orderBy: { city: "asc" } }),
    ])

    res.json({ properties, cities: cities.map((c) => c.city).filter(Boolean), pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Admin properties list error:", error instanceof Error ? error.message : error)
    if (error instanceof Prisma.PrismaClientValidationError) {
      res.status(400).json({ error: "Invalid search filter value. Check the search parameters and try again." })
      return
    }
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
      case "approve":
        await prisma.property.updateMany({ where: { id: { in: ids } }, data: { moderationStatus: "APPROVED", isPublished: true, reviewedAt: new Date() } })
        break
      case "reject":
        await prisma.property.updateMany({ where: { id: { in: ids } }, data: { moderationStatus: "REJECTED", reviewedAt: new Date() } })
        break
      case "publish":
        await prisma.property.updateMany({ where: { id: { in: ids } }, data: { isPublished: true } })
        break
      case "unpublish":
        await prisma.property.updateMany({ where: { id: { in: ids } }, data: { isPublished: false } })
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

/** Best-effort organic Meta share (Facebook + Instagram) for a property. Never fails the admin flow. */
router.post("/:id/share-meta", requireAdmin, requirePermission("properties", "write"), async (req: Request, res: Response) => {
  try {
    const property = await prisma.property.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, title: true, description: true, city: true, slug: true, coverImage: true, images: true, listingPurpose: true },
    })
    if (!property) { res.status(404).json({ error: "Property not found" }); return }

    // Duplicate guard: refuse a repeat post unless the caller explicitly forces
    // it (the admin "Re-share to Meta" action sends force: true).
    const force = (req.body as { force?: boolean } | undefined)?.force === true
    if (!force) {
      const existing = await prisma.metaPost.findFirst({
        where: { propertyId: property.id },
        orderBy: { createdAt: "desc" },
        select: { platform: true, postUrl: true, createdAt: true },
      })
      if (existing) {
        res.status(409).json({
          error: "This listing was already shared to Meta. Re-share explicitly to post again.",
          alreadyShared: true,
          platform: existing.platform,
          postUrl: existing.postUrl,
          createdAt: existing.createdAt,
        })
        return
      }
    }

    const results = await shareListingToMetaAll(property as {
      id: string
      title: string
      description: string
      city: string
      slug: string
      coverImage?: string | null
      images?: string | string[] | null
      listingPurpose?: string | null
    })

    for (const r of results) {
      console.log("[META]", "share result:", r.platform, r.ok ? "ok" : "failed", r.code, r.message, r.postUrl ?? "")
    }
    const posted = results.filter((r) => r.ok)
    const platformLabel = (p: string) => (p === "FACEBOOK" ? "Facebook" : p === "INSTAGRAM" ? "Instagram" : p)
    res.json({
      success: true,
      message: posted.length
        ? `Shared to ${posted.map((r) => platformLabel(r.platform)).join(" + ")}.`
        : "Share to Meta attempted — nothing was posted. " +
          results.filter((r) => !r.ok).map((r) => `${r.platform}: ${r.code} ${r.message}`).join("; "),
      results,
    })
  } catch (error) {
    console.error("[ADMIN/PROPERTIES]", "Share-meta error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
