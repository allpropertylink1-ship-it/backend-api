import { Router, Request, Response } from "express"
import { prisma } from "../lib/prisma"
import { Prisma } from "@prisma/client"
import { authenticate } from "../middleware/auth"
import { rejectRep, requireUserTypes } from "../middleware/persona"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { uniqueSlug } from "../lib/slug"
import { suggestSeo } from "../lib/seo-suggest"
import { SUB_TYPES } from "../lib/validations"
import {
  buildPropertyWhere,
  liveFeaturedWhere,
  stripNul,
  PROPERTY_TYPE_VALUES,
  LISTING_PURPOSE_VALUES,
  SECTION_VALUES,
} from "../lib/property-filters"
import { cleanCityCounts } from "../lib/cities"
import { invalidateCache } from "../lib/cache-invalidate"
import { getUploadsDir } from "../lib/uploads"
import { runSavedSearchMatch, invalidateSavedSearchMatchesForProperty } from "../lib/saved-search-matcher"
import { notifyPriceDropForFavorites, notifyRemovalForFavorites } from "../lib/saved-alerts"
import { notifyViewMilestone, isViewMilestone } from "../lib/listing-notifications"
import { removeMetaPostsForProperty, syncMetaAfterPropertyEdit } from "../services/meta-queue"
import { featureFlagStore } from "../lib/feature-flags"
import { rotateHomepage, propertyWhere, type HomepageSection } from "../lib/homepage-rotation"
import * as crypto from "crypto"
import * as fs from "fs"
import * as path from "path"

// Admin-editable kill-switch for paid featured placement (enforced in the GET /
// handler below). Featured placement is a product that is not on sale yet, so
// every featured surface stays inert until an admin explicitly enables this flag
// in admin → Feature flags. Fail-closed: an absent flag reads as disabled.
export const FEATURED_PLACEMENT_FLAG = "featured_placement"

const router = Router()

const PROPERTY_EDITABLE = [
  "title", "description", "price", "currency", "propertyType", "listingPurpose",
  "subType", "address", "city", "region", "bedrooms", "bathrooms", "area",
  "plotSize", "plotSizeUnit",
  "features", "images", "coverImage", "latitude", "longitude",
  "seoTitle", "seoDescription",
  "hasMultipleUnits", "unitMixDescription", "internalName",
] as const

// Minimal unit columns for list cards (From-price + bed range).
const UNIT_LIST_SELECT = {
  id: true, configuration: true, label: true, bedrooms: true,
  bathrooms: true, area: true, price: true, pricePeriod: true,
  listingPurpose: true, availableUnits: true, status: true,
} as const

// Full unit payload for detail / edit views.
const UNIT_DETAIL_ORDER = { createdAt: "asc" } as const

// Card projection for every public list path (latest shelves, featured strip,
// browse/search). Shared by the plain and featured-first queries so both
// stages return byte-identical shapes to the frontend.
const PROPERTY_CARD_SELECT = {
  id: true, slug: true, title: true, price: true, currency: true,
  propertyType: true, listingPurpose: true, status: true, city: true, region: true,
  bedrooms: true, bathrooms: true, area: true, images: true, coverImage: true,
  isFeatured: true, createdAt: true,
  hasMultipleUnits: true, unitMixDescription: true,
  units: { select: UNIT_LIST_SELECT },
  agent: { select: { id: true, firstName: true, lastName: true, avatar: true, phone: true, companyName: true, userTypes: true } },
} as const

const EDITABLE_SNAPSHOT = [...PROPERTY_EDITABLE, "slug"] as const

function editableSnapshot(property: Record<string, unknown>): Record<string, unknown> {
  const snap: Record<string, unknown> = {}
  for (const key of EDITABLE_SNAPSHOT) {
    if (property[key] !== undefined) snap[key] = property[key]
  }
  return snap
}

async function unlinkIfOrphan(oldUrl: string | null | undefined, excludeId: string): Promise<void> {
  if (!oldUrl || typeof oldUrl !== "string" || !oldUrl.startsWith("/uploads/properties/")) return
  try {
    const referencedCover = await prisma.property.findFirst({
      where: { id: { not: excludeId }, coverImage: oldUrl },
      select: { id: true },
    })
    if (referencedCover) return
    const candidates = await prisma.property.findMany({
      where: { id: { not: excludeId } },
      select: { images: true },
    })
    for (const row of candidates) {
      const imgs = (row.images as unknown as string[]) || []
      if (Array.isArray(imgs) && imgs.includes(oldUrl)) return
    }
    // Unit galleries share /uploads/properties/ — never delete a file
    // still referenced by any unit of any building.
    try {
      const unitRows = await (prisma as any).propertyUnit.findMany({
        select: { images: true },
      })
      for (const row of unitRows as { images: unknown }[]) {
        const imgs = (row.images as unknown as string[]) || []
        if (Array.isArray(imgs) && imgs.includes(oldUrl)) return
      }
    } catch {}
    const uploadsDir = getUploadsDir()
    const relative = oldUrl.replace(/^\/uploads\//, "")
    const filePath = path.join(uploadsDir, relative)
    const resolved = path.resolve(filePath)
    const propertiesDir = path.resolve(path.join(uploadsDir, "properties"))
    if (!resolved.startsWith(propertiesDir)) return
    try { if (fs.existsSync(resolved)) fs.unlinkSync(resolved) } catch {}
    const ext = path.extname(resolved)
    const baseWithoutExt = resolved.slice(0, -ext.length)
    const thumb = `${baseWithoutExt}-thumb${ext}`
    try { if (fs.existsSync(thumb)) fs.unlinkSync(thumb) } catch {}
    // also try alternative thumb ext (jpeg/webp interop)
    const altExt = ext === ".webp" ? ".jpg" : ext === ".jpg" ? ".webp" : null
    if (altExt) {
      const altThumb = `${baseWithoutExt}-thumb${altExt}`
      try { if (fs.existsSync(altThumb)) fs.unlinkSync(altThumb) } catch {}
    }
  } catch {
    // best-effort never fail
  }
}

async function unlinkImagesIfOrphan(urls: Array<string | null | undefined>, excludeId: string): Promise<void> {
  const unique = Array.from(new Set((urls || []).filter((u): u is string => typeof u === "string" && u.startsWith("/uploads/properties/"))))
  for (const url of unique) {
    try { await unlinkIfOrphan(url, excludeId) } catch {}
  }
}

function titleHash(title: string): string {
  return crypto.createHash("sha256").update(title).digest("hex")
}

/**
 * Per-lister cumulative views for card pills: SUM(viewCount) across ALL of the
 * seller's publicly visible listings. Reuses buildPropertyWhere so the badge
 * tracks the public list predicate exactly (a pending/rejected/unpublished or
 * soft-deleted row never inflates it) and stays consistent with the detail
 * endpoint's agentStats. One groupBy per page regardless of page size.
 *
 * Fail-open: if the aggregate read errors, the page still ships — the card
 * just degrades to a plain AGENT/OWNER pill without the views segment.
 */
async function attachAgentTotalViews<T extends { agent?: { id: string } | null }>(properties: T[]): Promise<T[]> {
  try {
    const agentIds = [...new Set(properties.map((p) => p.agent?.id).filter((id): id is string => !!id))]
    if (agentIds.length === 0) return properties
    const sums = await prisma.property.groupBy({
      by: ["agentId"],
      where: { AND: [buildPropertyWhere({}), { agentId: { in: agentIds } }] },
      _sum: { viewCount: true },
    })
    const viewsByAgent = new Map(sums.map((s) => [s.agentId, s._sum.viewCount ?? 0]))
    for (const p of properties) {
      if (p.agent) (p.agent as { totalViews?: number }).totalViews = viewsByAgent.get(p.agent.id) ?? 0
    }
  } catch {
    // badge degrades gracefully — never fail the list read over a stat
  }
  return properties
}

router.get("/", async (req: Request, res: Response) => {
  try {
    const { searchParams } = new URL(req.url, `http://${req.headers.host}`)
    const str = (name: string): string => stripNul(searchParams.get(name) || "")
    const search = str("search")
    const type = str("type").toUpperCase()
    const purpose = str("purpose").toUpperCase()
    const sectionRaw = str("section").toUpperCase()
    const city = str("city")
    const agentId = str("agentId")
    const minPrice = str("minPrice")
    const maxPrice = str("maxPrice")
    const minArea = str("minArea")
    const maxArea = str("maxArea")
    const bedrooms = str("bedrooms")
    const rawPage = str("page")
    const rawLimit = str("limit")
    const sort = str("sort") || "createdAt"
    const order = (str("order") || "desc").toLowerCase()
    const slugs = str("slugs").split(",").map((s) => s.trim()).filter(Boolean)

    // Validate query values before they reach the database. Invalid enum values
    // or NaN/Infinity numbers make Prisma throw, which used to return a 500.
    if (type && !(PROPERTY_TYPE_VALUES as readonly string[]).includes(type)) {
      res.status(400).json({ error: `Invalid search filter "type". Use one of: ${PROPERTY_TYPE_VALUES.join(", ")}.` })
      return
    }
    if (purpose && !(LISTING_PURPOSE_VALUES as readonly string[]).includes(purpose)) {
      res.status(400).json({ error: `Invalid search filter "purpose". Use one of: ${LISTING_PURPOSE_VALUES.join(", ")}.` })
      return
    }
    if (sectionRaw && !(SECTION_VALUES as readonly string[]).includes(sectionRaw)) {
      res.status(400).json({ error: `Invalid search filter "section". Use one of: ${SECTION_VALUES.join(", ")}.` })
      return
    }
    const pageNum = rawPage ? Number(rawPage) : 1
    if (!Number.isFinite(pageNum) || !Number.isInteger(pageNum) || pageNum < 1) {
      res.status(400).json({ error: "Invalid search filter \"page\": must be a positive whole number." })
      return
    }
    const limitNum = rawLimit ? Number(rawLimit) : 12
    if (!Number.isFinite(limitNum) || !Number.isInteger(limitNum) || limitNum < 1) {
      res.status(400).json({ error: "Invalid search filter \"limit\": must be a positive whole number." })
      return
    }
    for (const [name, value] of [
      ["minPrice", minPrice],
      ["maxPrice", maxPrice],
      ["minArea", minArea],
      ["maxArea", maxArea],
      ["bedrooms", bedrooms],
    ] as const) {
      if (value && !Number.isFinite(Number(value))) {
        res.status(400).json({ error: `Invalid search filter "${name}": must be a number.` })
        return
      }
    }
    const page = pageNum
    const limit = Math.min(50, limitNum)
    const section = sectionRaw as "PROPERTIES" | "AIRBNB" | "LAND" | ""
    // Guest favorites: explicit slug allowlist overrides the default 12-item
    // cap so the returned set covers (up to 200) saved listings.
    const effectiveLimit = slugs.length > 0 ? Math.min(200, Math.max(limit, slugs.length)) : limit

    const archive = searchParams.get("archive") === "1"
    const featuredOnly = searchParams.get("featured") === "1"
    const featuredFirst = searchParams.get("featuredFirst") === "1"
    const homepage = searchParams.get("homepage") === "1"
    const homepageSection = sectionRaw as HomepageSection

    // Homepage rotation: bypass normal pagination and use the rotation
    // algorithm (new-first, then unshown, then previously-shown after reset).
    if (homepage && homepageSection) {
      try {
        const rotated = await rotateHomepage({ section: homepageSection, limit })
        const ids = rotated.map((r) => r.id)
        if (ids.length === 0) {
          res.json({ properties: [], total: 0, page: 1, pageSize: limit, totalPages: 0 })
          return
        }
        const properties = await prisma.property.findMany({
          where: { id: { in: ids }, ...propertyWhere(homepageSection) } as any,
          orderBy: { createdAt: "desc" },
          select: PROPERTY_CARD_SELECT,
        }).then(attachAgentTotalViews)
        const total = await prisma.property.count({ where: propertyWhere(homepageSection) as any })
        res.json({
          properties,
          total,
          page: 1,
          pageSize: limit,
          totalPages: Math.ceil(total / limit),
        })
        return
      } catch (error) {
        console.error("[PROPERTIES]", "Homepage rotation error:", error instanceof Error ? error.message : error)
        res.json({ properties: [], total: 0, page: 1, pageSize: limit, totalPages: 0 })
        return
      }
    }

    // Paid-featured placement is gated behind `featured_placement` (see the
    // constant). Fail-closed by construction: an absent flag or a read error
    // keeps placement inert, so toggling `isFeatured` in the admin panel cannot
    // light a "paid" surface for free while nothing is being sold. When off,
    // ?featured=1 returns an empty set (the homepage strip stays hidden instead
    // of promoting arbitrary listings) and ?featuredFirst=1 is ignored (browse
    // and search stay newest-first). Only consulted on featured requests, so the
    // hot unfiltered list path never pays the flag read.
    let placementLive = false
    let archiveLive = false
    if (featuredOnly || featuredFirst) {
      try {
        placementLive = (await featureFlagStore.findByKey(FEATURED_PLACEMENT_FLAG))?.enabled === true
      } catch {
        placementLive = false
      }
    }
    if (archive) {
      try {
        archiveLive = (await featureFlagStore.findByKey("listing_lifecycle_filter"))?.enabled === true
      } catch {
        archiveLive = false
      }
    }
    if (featuredOnly && !placementLive) {
      res.json({ properties: [], total: 0, page, pageSize: effectiveLimit, totalPages: 0 })
      return
    }
    if (archive && !archiveLive) {
      res.json({ properties: [], total: 0, page, pageSize: effectiveLimit, totalPages: 0 })
      return
    }

    const where = buildPropertyWhere({
      search,
      type,
      purpose,
      section: section || undefined,
      city,
      agentId,
      minPrice,
      maxPrice,
      minArea,
      maxArea,
      bedrooms,
      includeLand: searchParams.get("includeLand") === "1",
      unitType: searchParams.get("unitType") || "",
      hasMultipleUnits: searchParams.get("hasMultipleUnits") || "",
      slugs,
      featured: featuredOnly,
      includeNonAvailable: archive && archiveLive,
    })

    // For archive, additionally filter to SOLD/RENTED status
    if (archive && archiveLive) {
      where.status = { in: ["SOLD", "RENTED"] }
    }

    const allowedSort = ["createdAt", "price", "viewCount"]
    const allowedOrder = ["asc", "desc"]
    const orderBy = allowedSort.includes(sort) && allowedOrder.includes(order)
      ? { [sort]: order }
      : { createdAt: "desc" }

    // An explicit sort is a direct instruction about ranking ("price: low to
    // high"). Honouring featuredFirst there would look like a broken sort, so
    // paid placement only preempts the default newest-first ordering. Derived
    // from the resolved `orderBy` rather than param presence, because every
    // frontend list view always sends sort=createdAt&order=desc for its default
    // state — a `!== null` check would disable featuredFirst everywhere.
    const defaultOrdering =
      Object.keys(orderBy).length === 1 &&
      (orderBy as { createdAt?: string }).createdAt === "desc"

    // featuredFirst pins live featured listings to the front of the result set
    // as a prefix, then continues with the caller's normal ordering. Implemented
    // as two windows over disjoint predicates (featured / NOT featured) rather
    // than a sort expression, because "featured" must decay on `featuredUntil`
    // — which Prisma cannot express inside orderBy. `total` still counts the
    // unsplit predicate, so pagination arithmetic is unchanged.
    if (featuredFirst && placementLive && !featuredOnly && defaultOrdering) {
      const now = new Date()
      const featuredWhere = { AND: [where, liveFeaturedWhere(now)] } as any
      const restWhere = { AND: [where, { NOT: liveFeaturedWhere(now) }] } as any
      const offset = (page - 1) * effectiveLimit

      const [featuredCount, total] = await Promise.all([
        prisma.property.count({ where: featuredWhere }),
        prisma.property.count({ where: where as any }),
      ])
      const totalPages = Math.ceil(total / effectiveLimit)

      if (offset >= featuredCount) {
        // Entirely past the featured prefix: page out of the rest only.
        const properties = await attachAgentTotalViews(await prisma.property.findMany({
          where: restWhere,
          orderBy: orderBy as any,
          skip: offset - featuredCount,
          take: effectiveLimit,
          select: PROPERTY_CARD_SELECT,
        }))
        res.json({ properties, total, page, pageSize: effectiveLimit, totalPages })
        return
      }

      const featured = await prisma.property.findMany({
        where: featuredWhere,
        orderBy: { createdAt: "desc" },
        skip: offset,
        take: Math.min(effectiveLimit, featuredCount - offset),
        select: PROPERTY_CARD_SELECT,
      })
      const shortfall = effectiveLimit - featured.length
      const filler = shortfall > 0
        ? await prisma.property.findMany({
            where: restWhere,
            orderBy: orderBy as any,
            take: shortfall,
            select: PROPERTY_CARD_SELECT,
          })
        : []
      res.json({ properties: await attachAgentTotalViews([...featured, ...filler]), total, page, pageSize: effectiveLimit, totalPages })
      return
    }

    const [properties, total] = await Promise.all([
      prisma.property.findMany({
        where: where as any,
        orderBy: orderBy as any,
        skip: (page - 1) * effectiveLimit,
        take: effectiveLimit,
        select: PROPERTY_CARD_SELECT,
      }).then(attachAgentTotalViews),
      prisma.property.count({ where: where as any }),
    ])

    res.json({
      properties,
      total,
      page,
      pageSize: effectiveLimit,
      totalPages: Math.ceil(total / effectiveLimit),
    })
  } catch (error) {
    console.error("[PROPERTIES]", "Properties list error:", error instanceof Error ? error.message : error)
    if (error instanceof Prisma.PrismaClientValidationError) {
      res.status(400).json({ error: "Invalid search filter value. Check the search parameters and try again." })
      return
    }
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/", authenticate, rejectRep, requireUserTypes("PROPERTY_OWNER", "AGENT"), async (req: Request, res: Response) => {
  try {
    const { title, description, price, currency, propertyType, listingPurpose, subType, address, city, region, bedrooms, bathrooms, area, plotSize, plotSizeUnit, features, images, coverImage: rawCoverImage, latitude, longitude, hasMultipleUnits, unitMixDescription, units: rawUnits } = req.body

    if (!title || !description || !address || !city || !region || !propertyType) {
      res.status(400).json({ error: "title, description, address, city, region, and propertyType are required" })
      return
    }
    if (subType) {
      const allowed = (SUB_TYPES[propertyType] || []).map((s) => s.value)
      if (!allowed.includes(subType)) {
        res.status(400).json({ error: `Invalid subType for ${propertyType}` })
        return
      }
    }
    // Validate per-configuration units (each bedsitter/studio/1BR row).
    const unitsArr: Record<string, unknown>[] = Array.isArray(rawUnits) ? rawUnits : []
    if (unitsArr.length > 20) {
      res.status(400).json({ error: "Maximum 20 unit configurations allowed" })
      return
    }
    for (const u of unitsArr) {
      const allowed = (SUB_TYPES[propertyType] || []).map((s) => s.value)
      if (!u.configuration || !allowed.includes(String(u.configuration))) {
        res.status(400).json({ error: `Invalid unit configuration for ${propertyType}` })
        return
      }
      if (u.images !== undefined) {
        if (!Array.isArray(u.images) || !(u.images as unknown[]).every((x) => typeof x === "string")) {
          res.status(400).json({ error: "Unit images must be an array of strings" })
          return
        }
        if ((u.images as string[]).length > 10) {
          res.status(400).json({ error: "Maximum 10 images allowed per unit" })
          return
        }
      }
    }
    if (hasMultipleUnits === true && unitsArr.length === 0) {
      res.status(400).json({ error: "Add at least one unit configuration when multiple units is enabled" })
      return
    }

    const imagesArr: string[] = Array.isArray(images) ? images : []
    if (imagesArr.length > 10) {
      res.status(400).json({ error: "Maximum 10 images allowed" })
      return
    }    let coverImage: string | undefined
    if (typeof rawCoverImage === "string" && rawCoverImage.trim().length > 0) {
      coverImage = rawCoverImage.trim()
    } else if (rawCoverImage != null && String(rawCoverImage).trim().length > 0) {
      coverImage = String(rawCoverImage).trim()
    }
    if (!coverImage) {
      if (imagesArr.length > 0 && typeof imagesArr[0] === "string" && imagesArr[0].trim().length > 0) {
        coverImage = imagesArr[0].trim()
      } else {
        res.status(400).json({ error: "Cover photo is required" })
        return
      }
    }
    if (!imagesArr.includes(coverImage)) {
      res.status(400).json({ error: "Cover photo must be one of the uploaded images" })
      return
    }

    // Phase 3 (2026-09): no listing approval — KYC verification is the only
    // gate. Verified users publish immediately and stay live on edit.
    const creator = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { kycStatus: true },
    })
    if (!creator || creator.kycStatus !== "VERIFIED") {
      res.status(403).json({ error: "ID verification must be approved before posting listings", code: "KYC_REQUIRED" })
      return
    }

    const unitPrices = unitsArr
      .map((u) => (u.price != null && u.price !== "" ? parseFloat(String(u.price)) : NaN))
      .filter((n) => Number.isFinite(n) && n > 0)
    let headlinePrice: number | undefined = price != null && price !== "" ? parseFloat(price) : undefined
    if ((headlinePrice === undefined || Number.isNaN(headlinePrice)) && unitPrices.length > 0) {
      headlinePrice = Math.min(...unitPrices)
    }

    const property = await prisma.property.create({
      data: {
        slug: await uniqueSlug(title),
        title,
        description,
        price: headlinePrice,
        currency: currency || "KES",
        propertyType,
        listingPurpose: listingPurpose || undefined,
        subType: subType || undefined,
        address,
        city,
        region,
        bedrooms: bedrooms != null ? parseInt(bedrooms) : undefined,
        bathrooms: bathrooms != null ? parseInt(bathrooms) : undefined,
        area: area != null ? parseInt(area) : undefined,
        plotSize: plotSize != null && plotSize !== "" ? parseFloat(plotSize) : undefined,
        plotSizeUnit: typeof plotSizeUnit === "string" && ["SQFT", "SQM", "ACRE", "HECTARE"].includes(plotSizeUnit) ? plotSizeUnit : undefined,
        features: Array.isArray(features) ? features : [],
        images: imagesArr,
        coverImage,
        latitude: latitude != null ? parseFloat(latitude) : undefined,
        longitude: longitude != null ? parseFloat(longitude) : undefined,
        hasMultipleUnits: hasMultipleUnits === true,
        unitMixDescription: typeof unitMixDescription === "string" && unitMixDescription.trim() ? unitMixDescription.trim() : undefined,
        units: unitsArr.length > 0 ? {
          create: unitsArr.map((u) => ({
            configuration: String(u.configuration),
            label: typeof u.label === "string" && u.label.trim() ? u.label.trim() : undefined,
            floor: u.floor != null && u.floor !== "" ? parseInt(String(u.floor)) : undefined,
            bedrooms: u.bedrooms != null && u.bedrooms !== "" ? parseInt(String(u.bedrooms)) : undefined,
            bathrooms: u.bathrooms != null && u.bathrooms !== "" ? parseInt(String(u.bathrooms)) : undefined,
            area: u.area != null && u.area !== "" ? parseInt(String(u.area)) : undefined,
            areaUnit: u.areaUnit === "SQFT" ? "SQFT" : undefined,
            price: u.price != null && u.price !== "" ? parseFloat(String(u.price)) : undefined,
            pricePeriod: typeof u.pricePeriod === "string" ? u.pricePeriod as never : undefined,
            listingPurpose: typeof u.listingPurpose === "string" ? u.listingPurpose as never : undefined,
            features: Array.isArray(u.features) ? (u.features as string[]) : [],
            images: Array.isArray(u.images) ? (u.images as string[]) : undefined,
            totalUnits: u.totalUnits != null && u.totalUnits !== "" ? parseInt(String(u.totalUnits)) : undefined,
            availableUnits: u.availableUnits != null && u.availableUnits !== "" ? parseInt(String(u.availableUnits)) : undefined,
            status: typeof u.status === "string" ? u.status as never : undefined,
          })),
        } : undefined,
        agentId: req.user!.userId,
        moderationStatus: "APPROVED",
        isPublished: true,
        publishedAt: new Date(),
        reviewedAt: new Date(),
      },
    })

    await invalidateCache("properties", "properties:*")

    // Saved-search match alerts — fire-and-forget, owner-created listing.
    // NEVER invoked from admin import/fixture/migration routes (spam guard).
    void runSavedSearchMatch(property.id, { source: "user" })

    res.status(201).json({ property })
  } catch (error) {
    console.error("[PROPERTIES]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error", detail: error instanceof Error ? error.message : String(error) })
  }
})

router.patch("/:id", authenticate, rateLimitMiddleware({ max: 40, windowMs: 60 * 60 * 1000, name: "property-edit" }), async (req: Request, res: Response) => {
  try {
    const propertyId = String(req.params.id)
    const userId = req.user!.userId

    const existing = await prisma.property.findUnique({
      where: { id: propertyId },
      include: { agent: { select: { id: true, aplAgentId: true } }, units: { select: { images: true } } },
    })
    if (!existing || existing.deletedAt) {
      res.status(404).json({ error: "Property not found" })
      return
    }
    const existingUnitImages: string[] = ((existing as unknown as { units?: { images: unknown }[] }).units ?? [])
      .flatMap((u) => (Array.isArray(u.images) ? (u.images as string[]) : []))
      .filter((x): x is string => typeof x === "string")

    const isAdmin = req.user!.role === "ADMIN"
    const isOwner = existing.agentId === userId
    const isRep = !isOwner && !isAdmin && req.user!.aplAgentId != null && existing.agent?.aplAgentId === req.user!.aplAgentId
    if (!isOwner && !isAdmin && !isRep) {
      res.status(403).json({ error: "Not authorized to edit this property" })
      return
    }

    const data: Record<string, unknown> = {}
    for (const key of PROPERTY_EDITABLE) {
      if (req.body[key] !== undefined) data[key] = req.body[key]
    }
    if (data.price !== undefined) data.price = parseFloat(data.price as string)
    if (data.bedrooms !== undefined) data.bedrooms = parseInt(data.bedrooms as string)
    if (data.bathrooms !== undefined) data.bathrooms = parseInt(data.bathrooms as string)
    if (data.area !== undefined) data.area = parseInt(data.area as string)
    if (data.plotSize !== undefined) data.plotSize = parseFloat(data.plotSize as string)
    if (data.plotSizeUnit !== undefined && !["SQFT", "SQM", "ACRE", "HECTARE"].includes(String(data.plotSizeUnit))) {
      res.status(400).json({ error: "plotSizeUnit must be SQFT, SQM, ACRE, or HECTARE" })
      return
    }
    if (data.latitude !== undefined) data.latitude = parseFloat(data.latitude as string)
    if (data.longitude !== undefined) data.longitude = parseFloat(data.longitude as string)
    if (data.coverImage !== undefined) {
      if (typeof data.coverImage === "string") data.coverImage = (data.coverImage as string).trim()
      else data.coverImage = String(data.coverImage).trim()
      if ((data.coverImage as string) === "") {
        res.status(400).json({ error: "Cover photo is required" })
        return
      }
    }
    // Representative edits are SEO-driven: never change the slug (old URLs must keep resolving).
    if (data.title !== undefined && !isRep) {
      const title = data.title as string
      if (title !== existing.title) data.slug = await uniqueSlug(title)
    }
    // Phase 3 (2026-09): no approval — owner edits stay live. Human title
    // edits retire any previously accepted SEO text until re-accepted.
    if (data.title !== undefined || data.description !== undefined) data.seoAccepted = false
    if ((req.body as Record<string, unknown>).acceptSeo === true) {
      if (data.seoTitle === undefined && data.seoDescription === undefined) {
        res.status(400).json({ error: "Provide seoTitle/seoDescription to accept" })
        return
      }
      data.seoAccepted = true
    }

    // Validate coverImage ∈ images and len(images) <=10 when either is being updated
    if (data.images !== undefined || data.coverImage !== undefined) {
      const newImagesRaw = data.images !== undefined ? data.images : (existing.images as unknown)
      const newImages: string[] | null = Array.isArray(newImagesRaw) ? (newImagesRaw as string[]) : null
      if (data.images !== undefined) {
        if (!Array.isArray(data.images)) {
          res.status(400).json({ error: "Images must be an array of strings" })
          return
        }
        if ((data.images as string[]).length > 10) {
          res.status(400).json({ error: "Maximum 10 images allowed" })
          return
        }
        if (!(data.images as string[]).every((x) => typeof x === "string")) {
          res.status(400).json({ error: "Images must be an array of strings" })
          return
        }
      } else if (newImages !== null && newImages.length > 10) {
        res.status(400).json({ error: "Maximum 10 images allowed" })
        return
      }
      const effectiveImages: string[] = (newImages as string[]) ?? ((existing.images as unknown as string[]) || [])
      const effectiveCover: string | null = (data.coverImage as string) ?? ((existing as any).coverImage as string | null) ?? null
      if (effectiveCover != null && effectiveCover !== "" && !effectiveImages.includes(effectiveCover)) {
        res.status(400).json({ error: "Cover photo must be one of the uploaded images" })
        return
      }
    }

    const oldSnapshot = editableSnapshot(existing as unknown as Record<string, unknown>)
    const oldCover = (existing as any).coverImage as string | null | undefined
    // Coerce hasMultipleUnits when sent as string (FormData / query clients).
    if (data.hasMultipleUnits !== undefined && typeof data.hasMultipleUnits !== "boolean") {
      const v = String(data.hasMultipleUnits).toLowerCase()
      data.hasMultipleUnits = v === "true" || v === "1"
    }
    // Per-configuration units replace (full replace when key present).
    const rawUnitsPatch = (req.body as Record<string, unknown>).units
    let unitsPatch: Record<string, unknown>[] | null = null
    if (rawUnitsPatch !== undefined) {
      if (!Array.isArray(rawUnitsPatch)) {
        res.status(400).json({ error: "Units must be an array" })
        return
      }
      unitsPatch = rawUnitsPatch as Record<string, unknown>[]
      if (unitsPatch.length > 20) {
        res.status(400).json({ error: "Maximum 20 unit configurations allowed" })
        return
      }
      const allowed = (SUB_TYPES[(data.propertyType as string) ?? (existing as any).propertyType] || []).map((s) => s.value)
      for (const u of unitsPatch) {
        if (!u.configuration || !allowed.includes(String(u.configuration))) {
          res.status(400).json({ error: `Invalid unit configuration` })
          return
        }
        if (u.images !== undefined) {
          if (!Array.isArray(u.images) || !(u.images as unknown[]).every((x) => typeof x === "string")) {
            res.status(400).json({ error: "Unit images must be an array of strings" })
            return
          }
          if ((u.images as string[]).length > 10) {
            res.status(400).json({ error: "Maximum 10 images allowed per unit" })
            return
          }
        }
      }
      if (data.hasMultipleUnits === true && unitsPatch.length === 0) {
        res.status(400).json({ error: "Add at least one unit configuration when multiple units is enabled" })
        return
      }
    }
    let updated: { [key: string]: unknown } | null = null
    if (Object.keys(data).length > 0 || unitsPatch !== null) {
      if (unitsPatch !== null) {
        const prismaAny = prisma as any
        const toCreate = unitsPatch.map((u) => ({
          configuration: String(u.configuration),
          label: typeof u.label === "string" && u.label.trim() ? u.label.trim() : undefined,
          floor: u.floor != null && u.floor !== "" ? parseInt(String(u.floor)) : undefined,
          bedrooms: u.bedrooms != null && u.bedrooms !== "" ? parseInt(String(u.bedrooms)) : undefined,
          bathrooms: u.bathrooms != null && u.bathrooms !== "" ? parseInt(String(u.bathrooms)) : undefined,
          area: u.area != null && u.area !== "" ? parseInt(String(u.area)) : undefined,
          areaUnit: u.areaUnit === "SQFT" ? "SQFT" : undefined,
          price: u.price != null && u.price !== "" ? parseFloat(String(u.price)) : undefined,
          pricePeriod: typeof u.pricePeriod === "string" ? u.pricePeriod : undefined,
          listingPurpose: typeof u.listingPurpose === "string" ? u.listingPurpose : undefined,
          features: Array.isArray(u.features) ? u.features : [],
          images: Array.isArray(u.images) ? u.images : undefined,
          totalUnits: u.totalUnits != null && u.totalUnits !== "" ? parseInt(String(u.totalUnits)) : undefined,
          availableUnits: u.availableUnits != null && u.availableUnits !== "" ? parseInt(String(u.availableUnits)) : undefined,
          status: typeof u.status === "string" ? u.status : undefined,
        }))
        // Derive headline price from cheapest unit when headline not set.
        if (data.price === undefined) {
          const prices = toCreate
            .map((u: Record<string, unknown>) => (typeof u.price === "number" ? u.price as number : NaN))
            .filter((n: number) => Number.isFinite(n) && n > 0)
          if (prices.length > 0) data.price = Math.min(...prices)
        }
        const txResult = await prisma.$transaction(async (tx: any) => {
          const upd = Object.keys(data).length > 0
            ? await tx.property.update({ where: { id: propertyId }, data })
            : await tx.property.findUnique({ where: { id: propertyId } })
          await tx.propertyUnit.deleteMany({ where: { propertyId } })
          if (toCreate.length > 0) {
            await tx.propertyUnit.createMany({ data: toCreate.map((u: Record<string, unknown>) => ({ ...u, propertyId })) })
          }
          return upd
        })
        updated = txResult as unknown as { [key: string]: unknown }
      } else {
        updated = await prisma.property.update({ where: { id: propertyId }, data })
      }
    }

    // delete-on-replace: unlink old file+thumb only if no other row references it, best-effort never fail
    if (data.coverImage !== undefined && oldCover && data.coverImage !== oldCover) {
      try { await unlinkIfOrphan(oldCover, propertyId) } catch {}
    }
    // Removed building/unit images: orphan-check best-effort.
    if (data.images !== undefined || unitsPatch !== null) {
      try {
        const newBuildingImages: string[] = Array.isArray(data.images)
          ? (data.images as string[])
          : ((existing.images as unknown as string[]) || [])
        const newUnitImages: string[] = unitsPatch !== null
          ? unitsPatch.flatMap((u) => (Array.isArray(u.images) ? (u.images as string[]) : [])).filter((x): x is string => typeof x === "string")
          : existingUnitImages
        const keep = new Set([...newBuildingImages, ...newUnitImages, String(data.coverImage ?? (existing as any).coverImage ?? "")])
        const oldBuildingImages: string[] = Array.isArray(existing.images as unknown) ? (existing.images as unknown as string[]) : []
        const removed = [...oldBuildingImages, ...existingUnitImages].filter((u) => u && !keep.has(u))
        if (removed.length > 0) await unlinkImagesIfOrphan(removed, propertyId)
      } catch {}
    }

    if (Object.keys(data).length > 0 || unitsPatch !== null) {
      try { await invalidateCache("properties", "properties:*") } catch {}
    }

    // Keep old social posts in line with the edit: Facebook text is updated in
    // place; Instagram captions cannot be edited, so the old post is removed
    // and a fresh one is queued. Best-effort, never slows the edit response.
    const socialFields = ["title", "description", "price", "currency", "bedrooms", "bathrooms", "coverImage", "images", "city", "listingPurpose"]
    if (socialFields.some((key) => data[key] !== undefined) || unitsPatch !== null) {
      void syncMetaAfterPropertyEdit(propertyId)
    }

    // Favorites alerts: compare the pre-edit DECIMAL snapshot against the
    // FINAL headline price after the commit (unit edits recompute headline =
    // min unit price), so a drop from a unit change is caught too.
    if (data.price !== undefined || unitsPatch !== null) {
      try {
        const after = await prisma.property.findUnique({ where: { id: propertyId }, select: { price: true } })
        await notifyPriceDropForFavorites({
          propertyId,
          oldPrice: existing.price,
          newPrice: after?.price ?? existing.price,
        })
      } catch { /* best-effort — never fail the edit */ }
    }

    if (isRep) {
      try {
        const newSnapshot = updated ? editableSnapshot(updated as unknown as Record<string, unknown>) : oldSnapshot
        await prisma.auditLog.create({
          data: {
            action: "PROPERTY_REP_EDIT",
            entityType: "PROPERTY",
            entityId: propertyId,
            oldData: oldSnapshot as unknown as Prisma.InputJsonValue,
            newData: newSnapshot as unknown as Prisma.InputJsonValue,
            ipAddress: req.ip || null,
            userId: req.user!.userId,
          },
        })
        if (existing.agentId) {
          await prisma.notification.create({
            data: {
              userId: existing.agentId,
              type: "SYSTEM",
              title: "Listing updated by your representative",
              message: `Your All Property Link representative updated "${existing.title}".`,
              link: `/properties/${(existing.city || "unknown").toLowerCase()}/${existing.slug}`,
            },
          })
        }
      } catch (error) {
        console.error("[PROPERTIES]", "Rep edit audit/notification error:", error instanceof Error ? error.message : error)
      }
    }

    res.json({ success: true })
  } catch (error) {
    console.error("[PROPERTIES]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", authenticate, async (req: Request, res: Response) => {
  try {
    const propertyId = String(req.params.id)
    const userId = req.user!.userId

    const existing = await prisma.property.findUnique({
      where: { id: propertyId },
      include: { agent: { select: { id: true, aplAgentId: true } } },
    })
    if (!existing || existing.deletedAt) {
      res.status(404).json({ error: "Property not found" })
      return
    }
    const isOwner = existing.agentId === userId
    const isAdmin = req.user!.role === "ADMIN"
    const isRep = !isOwner && !isAdmin && req.user!.aplAgentId != null && existing.agent?.aplAgentId === req.user!.aplAgentId
    if (!isOwner && !isAdmin && !isRep) {
      res.status(403).json({ error: "Not authorized to delete this property" })
      return
    }

    await prisma.property.update({
      where: { id: propertyId },
      data: { deletedAt: new Date() },
    })

    // Remove the listing's Facebook/Instagram posts from Meta too.
    await removeMetaPostsForProperty(propertyId)

    try { await invalidateCache("properties", "properties:*") } catch {}

    // Tell anyone who favorited this listing that it's been taken down.
    void notifyRemovalForFavorites({ propertyId, title: existing.title })

    if (isRep) {
      try {
        await prisma.auditLog.create({
          data: {
            action: "PROPERTY_REP_DELETE",
            entityType: "PROPERTY",
            entityId: propertyId,
            oldData: { title: existing.title } as unknown as Prisma.InputJsonValue,
            ipAddress: req.ip || null,
            userId: req.user!.userId,
          },
        })
        if (existing.agentId) {
          await prisma.notification.create({
            data: {
              userId: existing.agentId,
              type: "SYSTEM",
              title: "Listing deleted by your representative",
              message: `Your All Property Link representative deleted "${existing.title}".`,
              link: "/dashboard/listings",
            },
          })
        }
      } catch (error) {
        console.error("[PROPERTIES]", "Rep delete audit/notification error:", error instanceof Error ? error.message : error)
      }
    }

    res.json({ success: true })
  } catch (error) {
    console.error("[PROPERTIES]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/properties/:id/restore — undo a soft-delete while the row still
// exists (3-day recycle bin window; auto-purge removes it afterwards).
router.post("/:id/restore", authenticate, async (req: Request, res: Response) => {
  try {
    const propertyId = String(req.params.id)
    const userId = req.user!.userId

    const existing = await prisma.property.findUnique({
      where: { id: propertyId },
      include: { agent: { select: { id: true, aplAgentId: true } } },
    })
    if (!existing || existing.deletedAt) {
      res.status(404).json({ error: "Property not found" })
      return
    }
    const isOwner = existing.agentId === userId
    const isAdmin = req.user!.role === "ADMIN"
    const isRep = !isOwner && !isAdmin && req.user!.aplAgentId != null && existing.agent?.aplAgentId === req.user!.aplAgentId
    if (!isOwner && !isAdmin && !isRep) {
      res.status(403).json({ error: "Not authorized to restore this property" })
      return
    }

    await prisma.property.update({ where: { id: propertyId }, data: { deletedAt: null } })
    try { await invalidateCache("properties", "properties:*") } catch {}

    res.json({ success: true })
  } catch (error) {
    console.error("[PROPERTIES]", "Restore error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/properties/:id/purge — permanent, irreversible delete.
// Requires a prior soft-delete (3-day recycle bin), exact-title confirmation,
// and wipes: reviews (polymorphic targetId), files, caches. Linked payment
// claims survive with propertyId nulled (SetNull) + title snapshot in
// agentNotes. Writes one minimal PROPERTY_PURGE tombstone (no PII/details).
// Purged slugs are reserved forever via purged_slugs.
router.post("/:id/purge", authenticate, rateLimitMiddleware({ max: 5, windowMs: 60 * 60 * 1000, name: "property-purge" }), async (req: Request, res: Response) => {
  try {
    const propertyId = String(req.params.id)
    const userId = req.user!.userId
    const confirmTitle = (req.body as Record<string, unknown>)?.confirmTitle

    const existing = await prisma.property.findUnique({
      where: { id: propertyId },
      include: { agent: { select: { id: true, aplAgentId: true } } },
    })
    if (!existing) {
      res.status(404).json({ error: "Property not found" })
      return
    }
    if (!existing.deletedAt) {
      res.status(400).json({ error: "Listing must be deleted first — it enters a 3-day recycle bin before permanent purge" })
      return
    }
    const isOwner = existing.agentId === userId
    const isAdmin = req.user!.role === "ADMIN"
    const isRep = !isOwner && !isAdmin && req.user!.aplAgentId != null && existing.agent?.aplAgentId === req.user!.aplAgentId
    if (!isOwner && !isAdmin && !isRep) {
      res.status(403).json({ error: "Not authorized to permanently delete this property" })
      return
    }
    if (typeof confirmTitle !== "string" || confirmTitle !== existing.title) {
      res.status(400).json({ error: "confirmTitle must exactly match the listing title" })
      return
    }

    const images = (Array.isArray(existing.images) ? (existing.images as unknown as string[]) : []) || []
    const coverImage = (existing as unknown as { coverImage: string | null }).coverImage ?? null
    const imageCount = images.length + (coverImage && !images.includes(coverImage) ? 1 : 0)

    await prisma.$transaction(async (tx) => {
      await tx.review.deleteMany({ where: { targetType: "PROPERTY", targetId: propertyId } })
      await tx.favorite.deleteMany({ where: { targetType: "PROPERTY", propertyId: propertyId } })
      await tx.property.delete({ where: { id: propertyId } })
      await invalidateSavedSearchMatchesForProperty(propertyId)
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
            titleHash: titleHash(existing.title),
            imageCount,
            purgedBy: userId,
            isRep,
          } as unknown as Prisma.InputJsonValue,
          ipAddress: req.ip || null,
          userId,
        },
      })
    })

    try { await unlinkImagesIfOrphan([...images, coverImage], propertyId) } catch {}
    try { await invalidateCache("properties", "properties:*") } catch {}

    if (existing.agentId) {
      try {
        await prisma.notification.create({
          data: {
            userId: existing.agentId,
            type: "SYSTEM",
            title: "Listing permanently deleted",
            message: `"${existing.title}" was permanently deleted. This cannot be undone. Backup copies expire with retention.`,
            link: "/dashboard/listings",
          },
        })
      } catch (error) {
        console.error("[PROPERTIES]", "Purge notification error:", error instanceof Error ? error.message : error)
      }
    }

    res.json({ success: true })
  } catch (error) {
    console.error("[PROPERTIES]", "Purge error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// PATCH /api/properties/:id/status — mark no longer available (SOLD/RENTED),
// deactivate, or reactivate. Owner/admin/referring-rep only.
router.patch("/:id/status", authenticate, async (req: Request, res: Response) => {
  try {
    const { markNoLongerAvailable, deactivateListing, reactivateListing, reactivateFromSold, resetAvailabilityLadder } = await import("../lib/listing-lifecycle")
    const propertyId = String(req.params.id)
    const userId = req.user!.userId
    const isAdmin = req.user!.role === "ADMIN"

    // Fetch property with agent's aplAgentId to check referring agent authorization
    const property = await prisma.property.findUnique({
      where: { id: propertyId },
      select: { agentId: true, agent: { select: { aplAgentId: true } }, listingPurpose: true, deletedAt: true },
    })
    if (!property || property.deletedAt) {
      res.status(404).json({ error: "Property not found" })
      return
    }

    const isOwner = property.agentId === userId
    const isReferringRep = !isOwner && !isAdmin && req.user!.aplAgentId != null && property.agent?.aplAgentId === req.user!.aplAgentId

    const { action, level, unitId, reason } = req.body as {
      action: "SOLD" | "RENTED" | "DEACTIVATE" | "REACTIVATE" | "REACTIVATE_FROM_SOLD" | "NO_LONGER_AVAILABLE"
      level?: "BUILDING" | "UNIT"
      unitId?: string
      reason?: string
    }

    // Normalize NO_LONGER_AVAILABLE to SOLD/RENTED based on listingPurpose
    let normalizedAction = action
    if (action === "NO_LONGER_AVAILABLE") {
      normalizedAction = property.listingPurpose === "FOR_SALE" ? "SOLD" : "RENTED"
    }

    if (!["SOLD", "RENTED", "DEACTIVATE", "REACTIVATE", "REACTIVATE_FROM_SOLD"].includes(normalizedAction)) {
      res.status(400).json({ error: "Invalid action" })
      return
    }

    const actor = { userId, isAdmin, isRep: isReferringRep }

    // Authorization: owner, admin, or referring rep only
    if (!isOwner && !isAdmin && !isReferringRep) {
      res.status(403).json({ error: "Not authorized" })
      return
    }

    if (normalizedAction === "SOLD" || normalizedAction === "RENTED") {
      await markNoLongerAvailable({ propertyId, level: level ?? "BUILDING", status: normalizedAction, unitId, actor })
    } else if (normalizedAction === "DEACTIVATE") {
      await deactivateListing({ propertyId, actor, reason })
    } else if (normalizedAction === "REACTIVATE") {
      await reactivateListing({ propertyId, actor })
    } else if (normalizedAction === "REACTIVATE_FROM_SOLD") {
      await reactivateFromSold({ propertyId, actor })
    }

    // Reset the availability ladder on any explicit status change
    await resetAvailabilityLadder(propertyId)

    // Sold, rented or deactivated listings should not stay live on Meta.
    if (["SOLD", "RENTED", "DEACTIVATE"].includes(normalizedAction)) {
      await removeMetaPostsForProperty(propertyId)
    }

    res.json({ success: true })
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Internal server error"
    const status = msg.includes("not found") ? 404 : msg.includes("authorized") ? 403 : 500
    res.status(status).json({ error: msg })
  }
})

// POST /api/properties/:id/availability — public one-tap confirm from email/WhatsApp.
// No auth required; uses signed token for verification.
router.post("/:id/availability", async (req: Request, res: Response) => {
  try {
    const { config } = await import("../config")
    const { markNoLongerAvailable, resetAvailabilityLadder } = await import("../lib/listing-lifecycle")
    const propertyId = String(req.params.id)
    const { answer, token } = req.body as { answer: "yes" | "sold"; token: string }

    if (!["yes", "sold"].includes(answer)) {
      res.status(400).json({ error: "Invalid answer" })
      return
    }
    if (!token) {
      res.status(400).json({ error: "Missing token" })
      return
    }

    // Verify HMAC token
    const secret = config.lifecycleSigningSecret ?? config.jwt.accessSecret
    const expectedToken = crypto.createHmac("sha256", secret).update(`${propertyId}:${answer}`).digest("hex")
    if (!crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expectedToken))) {
      res.status(401).json({ error: "Invalid or expired token" })
      return
    }

    const property = await prisma.property.findUnique({ where: { id: propertyId } })
    if (!property || property.deletedAt) {
      res.status(404).json({ error: "Property not found" })
      return
    }

    if (answer === "sold") {
      await markNoLongerAvailable({
        propertyId,
        level: "BUILDING",
        status: property.listingPurpose === "FOR_SALE" ? "SOLD" : "RENTED",
        actor: { userId: property.agentId ?? "system", isAdmin: false, isRep: false },
      })
    } else {
      await resetAvailabilityLadder(propertyId)
    }

    res.json({ success: true })
  } catch (error) {
    console.error("[PROPERTIES]", "Availability confirm error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/properties/suggest-seo — Phase 3 (2026-09): pure suggestion,
// never persisted. The human title stays the truth; the panel offers
// Use / Edit / Keep mine, and PATCH .../properties/:id with
// { seoTitle, seoDescription, acceptSeo: true } applies it.
router.post("/suggest-seo", authenticate, async (req: Request, res: Response) => {
  try {
    const { title, propertyType, listingPurpose, city, area, price, pricePeriod, description, hasMultipleUnits, unitMixDescription } = req.body as Record<string, unknown>
    const priceNum = price === null || price === undefined || price === "" ? null : Number(price)
    if (price !== null && price !== undefined && price !== "" && Number.isNaN(priceNum)) {
      res.status(400).json({ error: "price must be a number" })
      return
    }
    res.json(suggestSeo({
      title: typeof title === "string" ? title : "",
      propertyType: typeof propertyType === "string" ? propertyType : "",
      listingPurpose: typeof listingPurpose === "string" ? listingPurpose : "",
      city: typeof city === "string" ? city : "",
      area: typeof area === "string" ? area : "",
      price: priceNum,
      pricePeriod: typeof pricePeriod === "string" ? pricePeriod : "TOTAL",
      description: typeof description === "string" ? description : "",
      hasMultipleUnits: hasMultipleUnits === true,
      unitMixDescription: typeof unitMixDescription === "string" ? unitMixDescription : "",
    }))
  } catch (error) {
    console.error("[PROPERTIES]", "Suggest SEO error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// Dedicated cities endpoint (cached 120s by the /api/properties cache
// middleware under its own URL key). Previously every list request paid
// for a full-table groupBy just to harvest this sidecar — MUST stay
// registered BEFORE "/:slug" below or the slug route swallows it.
router.get("/cities", async (req: Request, res: Response) => {
  try {
    const { searchParams: cityParams } = new URL(req.url, `http://${req.headers.host}`)
    const cityStr = (name: string): string => stripNul(cityParams.get(name) || "")
    const cityType = cityStr("type").toUpperCase()
    const citySectionRaw = cityStr("section").toUpperCase()
    const cityPurpose = cityStr("purpose").toUpperCase()
    if (cityType && !(PROPERTY_TYPE_VALUES as readonly string[]).includes(cityType)) {
      res.status(400).json({ error: `Invalid filter "type". Use one of: ${PROPERTY_TYPE_VALUES.join(", ")}.` })
      return
    }
    if (cityPurpose && !(LISTING_PURPOSE_VALUES as readonly string[]).includes(cityPurpose)) {
      res.status(400).json({ error: `Invalid filter "purpose". Use one of: ${LISTING_PURPOSE_VALUES.join(", ")}.` })
      return
    }
    if (citySectionRaw && !(SECTION_VALUES as readonly string[]).includes(citySectionRaw)) {
      res.status(400).json({ error: `Invalid filter "section". Use one of: ${SECTION_VALUES.join(", ")}.` })
      return
    }
    const citySection = citySectionRaw as "PROPERTIES" | "AIRBNB" | "LAND" | ""
    const archive = cityParams.get("archive") === "1"
    let archiveLive = false
    if (archive) {
      try {
        archiveLive = (await featureFlagStore.findByKey("listing_lifecycle_filter"))?.enabled === true
      } catch {
        archiveLive = false
      }
    }
    if (archive && !archiveLive) {
      res.json({ cities: [] })
      return
    }
    // Phase 3 (2026-09): counts include every type (LAND included) unless
    // ?type= narrows it — mirrors the listing default above. Release B:
    // reuse buildPropertyWhere so city counts apply the SAME moderation
    // predicate as the public listing (deletedAt + APPROVED + isPublished),
    // keeping counts honest against what a click actually shows.
    const cityWhere = buildPropertyWhere({ type: cityType, section: citySection || undefined, purpose: cityPurpose || undefined, includeNonAvailable: archive && archiveLive })
    if (archive && archiveLive) {
      cityWhere.status = { in: ["SOLD", "RENTED"] }
    }
    const cities = await prisma.property.groupBy({
      by: ["city"],
      where: cityWhere as any,
      _count: { city: true },
      orderBy: { _count: { city: "desc" } },
    })
    // The city column is free-typed, so merge case-duplicates
    // ("Nairobi"/"NAIROBI") and drop plot-size / bedroom / address
    // junk before serving chips.
    res.json({
      cities: cleanCityCounts(
        cities.map((c) => ({ city: c.city, count: c._count.city })),
      ),
    })
  } catch (error) {
    console.error("[PROPERTIES]", "Cities error:", error instanceof Error ? error.message : error)
    if (error instanceof Prisma.PrismaClientValidationError) {
      res.status(400).json({ error: "Invalid filter value. Check the query parameters and try again." })
      return
    }
    res.status(500).json({ error: "Internal server error" })
  }
})

const PROPERTY_CLICK_TYPES = ["PHONE", "WHATSAPP", "EMAIL", "CONTACT", "DETAIL"] as const

/**
 * POST /api/properties/:id/click
 * Public click beacon for the listing contact buttons (Call, WhatsApp, ...).
 * Best-effort analytics: only live, approved listings are counted.
 */
router.post(
  "/:id/click",
  rateLimitMiddleware({ max: 120, windowMs: 60 * 1000, name: "property-click" }),
  async (req: Request, res: Response) => {
    try {
      const clickType = String((req.body as { clickType?: unknown } | undefined)?.clickType || "").toUpperCase()
      if (!(PROPERTY_CLICK_TYPES as readonly string[]).includes(clickType)) {
        res.status(400).json({ error: `Invalid clickType. Use one of: ${PROPERTY_CLICK_TYPES.join(", ")}` })
        return
      }
      const property = await prisma.property.findFirst({
        where: {
          id: String(req.params.id),
          deletedAt: null,
          moderationStatus: "APPROVED",
          isPublished: true,
        },
        select: { id: true },
      })
      if (!property) {
        res.status(404).json({ error: "Property not found" })
        return
      }
      await prisma.clickLog.create({
        data: {
          targetType: "PROPERTY",
          targetId: property.id,
          clickType,
          ipAddress: req.ip || req.socket.remoteAddress || null,
          userAgent: req.get("user-agent") || null,
        },
      })
      res.status(204).end()
    } catch (error) {
      console.error("[PROPERTIES]", "Click log error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  },
)

router.get("/:slug", async (req: Request, res: Response) => {
  try {
    const property = await prisma.property.findUnique({
      where: { slug: String(req.params.slug) },      include: {
        agent: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, avatar: true, companyName: true, userTypes: true, primaryUserType: true } },
        units: { orderBy: { createdAt: "asc" } },
      },
    })

    // Release B: public detail reads honour the same moderation predicate as
    // the list and /cities endpoints. Without this, a listing an admin rejects
    // or unpublishes stays fully reachable by direct slug — and by any URL
    // search engines already indexed.
    if (
      !property ||
      property.deletedAt ||
      property.moderationStatus !== "APPROVED" ||
      property.isPublished !== true
    ) {
      res.status(404).json({ error: "Property not found" })
      return
    }

    // Fire-and-forget: increment view count, then check for view milestones.
    // Never blocks the detail read.
    void prisma.property.update({
      where: { id: property.id },
      data: { viewCount: { increment: 1 } },
      select: { viewCount: true },
    }).then((updated) => {
      if (updated && isViewMilestone(updated.viewCount)) {
        void notifyViewMilestone({
          propertyId: property.id,
          ownerId: property.agentId,
          owner: property.agent ? {
            email: property.agent.email,
            phone: property.agent.phone,
            primaryUserType: property.agent.primaryUserType,
            userTypes: property.agent.userTypes,
          } : null,
          viewCount: updated.viewCount,
          city: property.city,
          slug: property.slug,
          title: property.title,
        }).catch(() => {})
      }
    }).catch(() => {})

    // Seller activity snapshot for the contact card: number of live listings
    // + cumulative views across ALL of the seller's listings (not just this
    // one). Reuses buildPropertyWhere so it tracks the public list endpoint
    // exactly (Release B: that now also excludes pending/rejected/unpublished
    // rows) and the "More from this seller" rail totals stay in agreement.
    const agentId = property.agentId
    let agentStats: { listingCount: number; totalViews: number } | null = null
    if (property.agent && agentId) {
      const agentWhere = buildPropertyWhere({ agentId })
      const [listingCount, viewsAgg] = await Promise.all([
        prisma.property.count({ where: agentWhere }),
        prisma.property.aggregate({ where: agentWhere, _sum: { viewCount: true } }),
      ])
      agentStats = { listingCount, totalViews: viewsAgg._sum.viewCount ?? 0 }
    }

    res.json({
      property: {
        ...property,
        agent: property.agent ? { ...property.agent, ...(agentStats ?? {}) } : null,
      },
    })
  } catch (error) {
    console.error("[PROPERTIES]", "Property detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
