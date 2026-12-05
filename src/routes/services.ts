import { Router, Request, Response, NextFunction } from "express"
import * as crypto from "crypto"
import * as fs from "fs"
import * as path from "path"
import { prisma } from "../lib/prisma"
import { Prisma } from "@prisma/client"
import { authenticate } from "../middleware/auth"
import { rateLimitMiddleware } from "../middleware/rate-limit"
import { rateLimit as rateLimitFn } from "../lib/rate-limiter"
import { auditLogStore } from "../lib/audit"
import { config } from "../config"
import { invalidateCache } from "../lib/cache-invalidate"
import { getUploadsDir } from "../lib/uploads"
import { canonicalCode, categorySlugForSpecialty } from "../lib/service-taxonomy"
import { rotateHomepage, serviceWhere, type HomepageSection } from "../lib/homepage-rotation"

const router = Router()

/** Mask Kenyan phone-like sequences in free text (public responses only). */
export function scrubPhonesInText(text: string): string {
  return text.replace(/(\+254[\s-]?\d[\d\s-]{7,}\d|0[17]\d{2}[\s-]?\d{3}[\s-]?\d{3})/g, "[hidden — sign in to view]")
}

/** Crawler / previewbot user-agents whose hits must not inflate viewCount. */
export function isBotUserAgent(ua: string | undefined): boolean {
  if (!ua) return false
  return /bot|crawl|spider|slurp|mediapartners|baidu|yandex|sogou|exabot|facebot|facebookexternal|embedly|quora|linkedinbot|twitterbot|telegrambot|whatsapp|preview|pingdom|uptimerobot/i.test(ua)
}

/**
 * Shelf clause for the services list. FUNDI / SERVICE_PROVIDER match listings
 * whose primary OR any extra shelf has that category type (BOTH counts for
 * both rails). Returns null for anything else (no filtering). Pure — unit
 * tested in scripts/services-gate.test.ts.
 */
export function buildShelfClause(shelf: string): Record<string, unknown> | null {
  if (shelf !== "FUNDI" && shelf !== "SERVICE_PROVIDER") return null
  const shelfMatch = { type: { in: [shelf, "BOTH"] } }
  return {
    OR: [
      { category: shelfMatch },
      { extraCategories: { some: { category: shelfMatch } } },
    ],
  }
}

/**
 * Normalize the shelves for a listing write. Accepts the legacy single
 * `categoryId` plus an optional `categoryIds` array (multi-shelf: one advert
 * across several sectors, or chips shown separately). Returns the deduped
 * list with the primary first. Caps at 10 shelves.
 */
export function normalizeCategoryIds(body: Record<string, unknown>): string[] {
  const out: string[] = []
  const push = (v: unknown) => {
    const id = String(v || "").trim()
    if (id && !out.includes(id)) out.push(id)
  }
  push(body.categoryId)
  if (Array.isArray(body.categoryIds)) {
    for (const v of (body.categoryIds as unknown[]).slice(0, 10)) push(v)
  }
  return out.slice(0, 10)
}

export async function resolveCategoryIds(ids: string[]): Promise<{ id: string }[]> {
  if (ids.length === 0) return []
  const cats = await prisma.serviceCategory.findMany({
    where: { id: { in: ids } },
    select: { id: true },
  })
  const found = new Set(cats.map((c) => c.id))
  return ids.filter((id) => found.has(id)).map((id) => ({ id }))
}

/** Shape a service row with `category` + `extraCategories` into the public
 *  `categories[]` array (primary first, deduped by id). Keeps `category` for old clients. */
export function withCategories<T extends {
  category: unknown
  extraCategories?: { category: unknown }[]
}>(row: T): T & { categories: unknown[] } {
  const idOf = (c: unknown): string | null =>
    typeof c === "object" && c !== null && typeof (c as { id?: unknown }).id === "string"
      ? (c as { id: string }).id
      : null
  const seen = new Set<string>()
  const primaryId = idOf(row.category)
  if (primaryId) seen.add(primaryId)
  const extras = (row.extraCategories ?? [])
    .map((e) => e.category)
    .filter((c) => {
      const id = idOf(c)
      if (!id || seen.has(id)) return false
      seen.add(id)
      return true
    })
  return { ...row, categories: [row.category, ...extras] }
}

/**
 * Sanitize per-shelf prices [{categoryId, price}]. Every entry must point at
 * one of the listing's own shelves with a finite non-negative price.
 * Returns undefined when input isn't an array (field left untouched on PATCH).
 */
export function sanitizeShelfPrices(
  input: unknown,
  shelfIds: string[]
): { categoryId: string; price: number }[] | undefined {
  if (!Array.isArray(input)) return undefined
  const out: { categoryId: string; price: number }[] = []
  for (const row of input) {
    if (typeof row !== "object" || row === null) continue
    const r = row as Record<string, unknown>
    const categoryId = String(r.categoryId || "").trim()
    const price = typeof r.price === "number" ? r.price : parseFloat(String(r.price ?? ""))
    if (!categoryId || !shelfIds.includes(categoryId)) continue
    if (!Number.isFinite(price) || price < 0) continue
    if (out.some((e) => e.categoryId === categoryId)) continue
    out.push({ categoryId, price })
  }
  return out
}

export function isValidCoverRef(v: unknown): v is string {
  return (
    typeof v === "string" &&
    v.length > 0 &&
    (v.startsWith("/uploads/") || v.startsWith("https://") || v.startsWith("http://localhost"))
  )
}

export async function allowedCategoryIdsForUser(userId: string): Promise<Set<string>> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { specialties: true },
  })
  const specs = (user?.specialties ?? []) as string[]
  const slugs = new Set<string>()
  for (const raw of specs) {
    if (typeof raw !== "string") continue
    slugs.add(categorySlugForSpecialty(canonicalCode(raw.trim().toUpperCase())))
  }
  if (slugs.size === 0) return new Set()
  const cats = await prisma.serviceCategory.findMany({
    where: { slug: { in: [...slugs] } },
    select: { id: true },
  })
  return new Set(cats.map((c) => c.id))
}

// Single-listing plan (2026-09): Fundis / Service Providers own max ONE ACTIVE
// ServiceListing. Soft-deleted rows don't count, so delete-then-create replaces.
export const SINGLE_LISTING_LIMIT_CODE = "SINGLE_LISTING_LIMIT"
export const SPECIALTIES_REQUIRED_CODE = "SPECIALTIES_REQUIRED"
export const SHELVES_SYNCED_CODE = "SHELVES_SYNCED_FROM_PROFILE"

export async function countActiveServiceListings(userId: string): Promise<number> {
  return prisma.serviceListing.count({ where: { userId, deletedAt: null } })
}

/** Pure: specialty codes -> deduped listing-shelf slugs (alias-aware). */
export function specialtySlugsForProfile(specialties: unknown): string[] {
  if (!Array.isArray(specialties)) return []
  const out: string[] = []
  for (const raw of specialties) {
    if (typeof raw !== "string") continue
    const code = raw.trim().toUpperCase()
    if (!code) continue
    const slug = categorySlugForSpecialty(canonicalCode(code))
    if (slug && !out.includes(slug)) out.push(slug)
  }
  return out
}

/** Pure: keep only shelfPrices rows pointing at the listing's own shelves. */
export function pruneShelfPricesToShelves(
  input: unknown,
  shelfIds: string[]
): { categoryId: string; price: number }[] {
  const parsed = sanitizeShelfPrices(input, shelfIds)
  return parsed ?? []
}

/**
 * Immediate server-side sync: rewrite a user's SINGLE active listing shelves
 * to match their current profile specialties. Skips when 0 or 2+ active
 * (grandfathered multi-listing users are never auto-merged).
 */
export async function syncSingleListingToSpecialties(
  userId: string,
  specialties: unknown
): Promise<{ synced: boolean; reason?: string }> {
  const slugs = specialtySlugsForProfile(specialties)
  if (slugs.length === 0) return { synced: false, reason: "empty-specialties" }
  const active = await prisma.serviceListing.findMany({
    where: { userId, deletedAt: null },
    select: { id: true, categoryId: true, shelfPrices: true },
  })
  if (active.length !== 1) return { synced: false, reason: active.length === 0 ? "no-listing" : "multi-grandfathered" }
  const cats = await prisma.serviceCategory.findMany({
    where: { slug: { in: slugs } },
    select: { id: true, slug: true },
  })
  const bySlug = new Map(cats.map((c) => [c.slug, c.id]))
  const next = slugs.map((s) => bySlug.get(s)).filter((v): v is string => !!v)
  if (next.length === 0) return { synced: false, reason: "no-matching-categories" }
  const listing = active[0]
  const extras = await prisma.serviceListingCategory.findMany({
    where: { serviceListingId: listing.id },
    select: { categoryId: true },
  })
  const current = [listing.categoryId, ...extras.map((e) => e.categoryId)].sort()
  if (JSON.stringify([...next].sort()) === JSON.stringify(current)) return { synced: true }
  const pruned = pruneShelfPricesToShelves(listing.shelfPrices, next)
  await prisma.$transaction(async (tx) => {
    await tx.serviceListing.update({
      where: { id: listing.id },
      data: { categoryId: next[0], shelfPrices: pruned },
    })
    await tx.serviceListingCategory.deleteMany({ where: { serviceListingId: listing.id } })
    if (next.length > 1) {
      await tx.serviceListingCategory.createMany({
        data: next.slice(1).map((id) => ({ serviceListingId: listing.id, categoryId: id })),
        skipDuplicates: true,
      })
    }
  })
  return { synced: true }
}

async function unlinkServiceFileIfOrphan(fileUrl: string | null | undefined, excludeId: string): Promise<void> {
  if (!fileUrl || typeof fileUrl !== "string" || !fileUrl.startsWith("/uploads/services/")) return
  try {
    const candidates = await prisma.serviceListing.findMany({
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
    const servicesDir = path.resolve(path.join(uploadsDir, "services"))
    if (!resolved.startsWith(servicesDir)) return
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

async function requireServiceProvider(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.user) { res.status(401).json({ error: "Authentication required" }); return }
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.userId },
      select: { userTypes: true },
    })
    const types = user?.userTypes ?? []
    if (!types.includes("FUNDI" as any) && !types.includes("SERVICE_PROVIDER" as any)) {
      res.status(403).json({ error: "Only Fundis and Service Providers can manage services" })
      return
    }
    next()
  } catch { res.status(500).json({ error: "Internal server error" }) }
}

router.get("/categories", async (_req: Request, res: Response) => {
  try {
    const categories = await prisma.serviceCategory.findMany({
      orderBy: { name: "asc" },
      include: {
        children: { orderBy: { name: "asc" } },
        _count: { select: { serviceListings: { where: { moderationStatus: "APPROVED", status: "ACTIVE", deletedAt: null } } } },
      },
    })

    const rootCategories = categories.filter((c) => !c.parentId)

    res.json({ categories: rootCategories })
  } catch (error) {
    console.error("[SERVICES]", "Categories list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// GET /api/services/categories/mine — per-user filtered tree (private).
// Only sectors/children intersecting the caller's specialties. Never cached
// shared: private, no-store (admin api-client + Redis must not reuse it).
router.get("/categories/mine", authenticate, async (req: Request, res: Response) => {
  try {
    const allowed = await allowedCategoryIdsForUser(req.user!.userId)
    const categories = await prisma.serviceCategory.findMany({
      orderBy: { name: "asc" },
      include: {
        children: { orderBy: { name: "asc" } },
        _count: { select: { serviceListings: { where: { moderationStatus: "APPROVED", status: "ACTIVE", deletedAt: null } } } },
      },
    })
    const roots = categories
      .filter((c) => !c.parentId)
      .map((r) => ({
        ...r,
        children: (r as unknown as { children: { id: string }[] }).children.filter((ch) => allowed.has(ch.id)),
      }))
      // Keep a root if the root itself is allowed (sector-level listers) or
      // it still has allowed children. Drop empty sectors entirely.
      .filter((r) => allowed.has(r.id) || (r as unknown as { children: unknown[] }).children.length > 0)
    res.setHeader("Cache-Control", "private, no-store")
    res.json({ categories: roots })
  } catch (error) {
    console.error("[SERVICES]", "Categories/mine error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/", async (req: Request, res: Response) => {
  try {
    const { searchParams } = new URL(req.url, `http://${req.headers.host}`)
    const search = searchParams.get("search") || ""
    const category = searchParams.get("category") || ""
    const city = searchParams.get("city") || ""
    const page = Math.max(1, parseInt(searchParams.get("page") || "1"))
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "20")))
    const sort = searchParams.get("sort") || "createdAt"
    const order = (searchParams.get("order") || "desc").toLowerCase()
    const ids = (searchParams.get("ids") || "").split(",").map((s) => s.trim()).filter(Boolean)
    // Guest favorites: explicit id allowlist raises the default cap so every
    // saved (favorite) service comes back in one call.
    const effectiveLimit = ids.length > 0 ? Math.min(200, Math.max(limit, ids.length)) : limit

    const where: Record<string, unknown> = {
      moderationStatus: "APPROVED",
      status: "ACTIVE",
      deletedAt: null,
    }
    if (ids.length > 0) where.id = { in: ids }

    const andClauses: Record<string, unknown>[] = []
    if (search) {
      andClauses.push({
        OR: [
          { title: { contains: search, mode: "insensitive" } },
          { description: { contains: search, mode: "insensitive" } },
        ],
      })
    }
    if (city) where.city = { equals: city, mode: "insensitive" }
    // Shelf filter (survives the FUNDI→SERVICE_PROVIDER user merge):
    // ?shelf=FUNDI|SERVICE_PROVIDER matches the primary OR any extra shelf
    // whose category type is the shelf or BOTH. Legacy ?type= is treated as
    // the same alias so old homepage / directory URLs keep working after
    // POST /api/admin/users/backfill-provider-types removes FUNDI markers.
    const shelf = searchParams.get("shelf") || searchParams.get("type") || ""
    const homepage = searchParams.get("homepage") === "1"
    const homepageSection = (searchParams.get("section") || "") as HomepageSection

    // Homepage rotation: bypass normal pagination and use the rotation
    // algorithm (new-first, then unshown, then previously-shown after reset).
    if (homepage && homepageSection) {
      try {
        const rotated = await rotateHomepage({ section: homepageSection, limit })
        const ids = rotated.map((r) => r.id)
        if (ids.length === 0) {
          res.json({ services: [], total: 0, page: 1, pageSize: limit, totalPages: 0 })
          return
        }
        // Re-fetch full service data for the selected IDs, preserving section filter
        const services = await prisma.serviceListing.findMany({
          where: { id: { in: ids }, ...serviceWhere(homepageSection) } as any,
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            title: true,
            description: true,
            price: true,
            currency: true,
            pricePeriod: true,
            shelfPrices: true,
            coverImage: true,
            location: true,
            city: true,
            region: true,
            images: true,
            tags: true,
            viewCount: true,
            createdAt: true,
            user: {
              select: {
                firstName: true,
                lastName: true,
                companyName: true,
                businessLogo: true,
                kycStatus: true,
              },
            },
            category: {
              select: {
                id: true,
                name: true,
                slug: true,
                icon: true,
                type: true,
              },
            },
            extraCategories: {
              select: {
                category: {
                  select: {
                    id: true,
                    name: true,
                    slug: true,
                    icon: true,
                    type: true,
                  },
                },
              },
            },
          },
        })
        const total = await prisma.serviceListing.count({ where: serviceWhere(homepageSection) as any })
        res.json({
          services: services.map((s) => withCategories(s as unknown as { category: unknown; extraCategories: { category: unknown }[] })),
          total,
          page: 1,
          pageSize: limit,
          totalPages: Math.ceil(total / limit),
        })
        return
      } catch (error) {
        console.error("[SERVICES]", "Homepage rotation error:", error instanceof Error ? error.message : error)
        res.json({ services: [], total: 0, page: 1, pageSize: limit, totalPages: 0 })
        return
      }
    }

    const shelfClause = buildShelfClause(shelf)
    if (shelfClause) andClauses.push(shelfClause)
    if (category) {
      // Matches the primary shelf OR any extra shelf of the listing.
      const catMatch = {
        OR: [
          { slug: category },
          { id: category },
        ],
      }
      andClauses.push({
        OR: [
          { category: catMatch },
          { extraCategories: { some: { category: catMatch } } },
        ],
      })
    }
    if (andClauses.length > 0) where.AND = andClauses

    const allowedSort = ["createdAt", "price", "viewCount"]
    const allowedOrder = ["asc", "desc"]
    const orderBy = allowedSort.includes(sort) && allowedOrder.includes(order)
      ? { [sort]: order }
      : { createdAt: "desc" }

    const [services, total] = await Promise.all([
      prisma.serviceListing.findMany({
        where: where as any,
        orderBy: orderBy as any,
        skip: (page - 1) * effectiveLimit,
        take: effectiveLimit,
        select: {
          id: true,
          title: true,
          description: true,
          price: true,
          currency: true,
          pricePeriod: true,
          shelfPrices: true,
          coverImage: true,
          location: true,
          city: true,
          region: true,
          images: true,
          tags: true,
          viewCount: true,
          createdAt: true,
          user: {
            select: {
              firstName: true,
              lastName: true,
              companyName: true,
              businessLogo: true,
              kycStatus: true,
            },
          },
          category: {
            select: {
              id: true,
              name: true,
              slug: true,
              icon: true,
              type: true,
            },
          },
          extraCategories: {
            select: {
              category: {
                select: {
                  id: true,
                  name: true,
                  slug: true,
                  icon: true,
                  type: true,
                },
              },
            },
          },
        },
      }),
      prisma.serviceListing.count({ where: where as any }),
    ])

    res.json({
      services: services.map((s) => withCategories(s as unknown as { category: unknown; extraCategories: { category: unknown }[] })),
      total,
      page,
      totalPages: Math.ceil(total / effectiveLimit),
    })
  } catch (error) {
    console.error("[SERVICES]", "Services list error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get("/:id", async (req: Request, res: Response) => {
  try {
    // Defense in depth: detail is PII-adjacent (scrubbed prose + gated contact
    // flag). Never allow shared/proxy caching.
    res.setHeader("Cache-Control", "private, no-store")
    res.setHeader("Vary", "Cookie")
    const service = await prisma.serviceListing.findUnique({
      where: { id: String(req.params.id) },
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            companyName: true,
            phone: true,
            email: true,
            businessLogo: true,
            specialties: true,
            kycStatus: true,
          },
        },
        category: {
          select: {
            id: true,
            name: true,
            slug: true,
            icon: true,
          },
        },
        extraCategories: {
          select: {
            category: {
              select: {
                id: true,
                name: true,
                slug: true,
                icon: true,
              },
            },
          },
        },
      },
    })

    if (!service || service.deletedAt || service.moderationStatus !== "APPROVED" || service.status !== "ACTIVE") {
      res.status(404).json({ error: "Service listing not found" })
      return
    }

    const kycVerified = (service.user as unknown as { kycStatus?: string }).kycStatus === "VERIFIED"

    // Human reads only: crawlers / link previews must not inflate popularity.
    if (!isBotUserAgent(req.headers["user-agent"])) {
      prisma.serviceListing.update({
        where: { id: service.id },
        data: { viewCount: { increment: 1 } },
      }).catch(() => {})
    }

    const ratingAgg = await prisma.review.aggregate({
      where: {
        targetType: "USER",
        targetId: service.user.id,
      },
      _avg: { rating: true },
      _count: { rating: true },
    })

    const shaped = withCategories(service as unknown as { category: unknown; extraCategories: { category: unknown }[] }) as unknown as {
      user: { phone?: unknown; email?: unknown; kycStatus?: unknown }
      description?: unknown
    } & Record<string, unknown>
    // PII never leaves this endpoint: contact comes only from the authed
    // GET /:id/contact (audited + capped). Scrub numbers baked into prose.
    // kycStatus is internal — the public boolean is isKycVerified.
    shaped.user.phone = null
    shaped.user.email = null
    delete shaped.user.kycStatus
    if (typeof shaped.description === "string" && shaped.description) {
      shaped.description = scrubPhonesInText(shaped.description)
    }

    res.json({
      service: {
        ...shaped,
        avgRating: ratingAgg._avg.rating ? Number(ratingAgg._avg.rating.toFixed(1)) : null,
        reviewCount: ratingAgg._count.rating,
        isKycVerified: kycVerified,
        contactGated: true,
      },
    })
  } catch (error) {
    console.error("[SERVICES]", "Service detail error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.get(
  "/:id/contact",
  authenticate,
  rateLimitMiddleware({ max: 60, windowMs: 60000, name: "contact-reveal" }),
  async (req: Request, res: Response) => {
    try {
      // PII response: never store in shared caches or the browser HTTP cache.
      res.setHeader("Cache-Control", "private, no-store")
      res.setHeader("Vary", "Cookie")
      const service = await prisma.serviceListing.findUnique({
        where: { id: String(req.params.id) },
        select: {
          id: true,
          title: true,
          deletedAt: true,
          moderationStatus: true,
          status: true,
          user: { select: { id: true, phone: true, email: true } },
        },
      })
      if (!service || service.deletedAt || service.moderationStatus !== "APPROVED" || service.status !== "ACTIVE") {
        res.status(404).json({ error: "Service listing not found" })
        return
      }
      // Terms gate: caller must have accepted the current Terms version
      // (config.termsVersion, default "2026-09-17"). Mirrors POST /consent
      // idempotency check (acceptedTermsAt + matching termsVersion + ageConfirmed).
      const caller = await prisma.user.findUnique({
        where: { id: req.user!.userId },
        select: { acceptedTermsAt: true, termsVersion: true, ageConfirmed: true },
      })
      if (!caller?.acceptedTermsAt || caller.termsVersion !== config.termsVersion || !caller.ageConfirmed) {
        res.status(403).json({ error: "Please accept the latest Terms of Service to view contact details.", code: "TERMS_UPDATE" })
        return
      }
      const { allowed } = await rateLimitFn(`user:${req.user!.userId}`, {
        max: 50,
        windowMs: 24 * 60 * 60 * 1000,
        key: "contact-reveal",
      })
      if (!allowed) {
        res.status(429).json({ error: "Daily contact view limit reached. Try again tomorrow.", code: "REVEAL_LIMIT" })
        return
      }
      auditLogStore.create({
        action: "SERVICE_CONTACT_REVEAL",
        entityType: "ServiceListing",
        entityId: service.id,
        userId: req.user!.userId,
        ipAddress: req.ip,
        newData: { providerId: service.user.id, via: "contact-endpoint" },
      }).catch(() => {})
      res.json({ phone: service.user.phone ?? null, email: service.user.email ?? null })
    } catch (error) {
      console.error("[SERVICES]", "Contact reveal error:", error instanceof Error ? error.message : error)
      res.status(500).json({ error: "Internal server error" })
    }
  }
)

router.post("/create", authenticate, requireServiceProvider, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.userId
    const { title, description, price, pricePeriod, location, city, region, images, tags } = req.body
    const owner = await prisma.user.findUnique({
      where: { id: userId },
      select: { specialties: true },
    })
    const profileSpecs = ((owner?.specialties ?? []) as unknown[]).filter(
      (s): s is string => typeof s === "string" && s.trim().length > 0
    )
    if (profileSpecs.length === 0) {
      res.status(400).json({ error: "Add at least one specialty to your business profile first.", code: SPECIALTIES_REQUIRED_CODE })
      return
    }

    // Single-listing plan: one ACTIVE listing per user (soft-deleted don't count).
    if ((await countActiveServiceListings(userId)) >= 1) {
      res.status(409).json({ error: "You already have an active service listing. Edit it instead of creating a new one.", code: SINGLE_LISTING_LIMIT_CODE })
      return
    }

    // Shelves auto-sync from profile specialties; client-supplied categoryIds
    // are ignored (legacy customs with no matching category fall back to them).
    const allowed = await allowedCategoryIdsForUser(userId)
    let shelfIds: string[]
    if (allowed.size > 0) {
      shelfIds = [...allowed]
    } else {
      shelfIds = normalizeCategoryIds(req.body as Record<string, unknown>)
    }
    // Currency is always KES (no selector in UI); ignore anything else.
    const shelfPrices = sanitizeShelfPrices((req.body as Record<string, unknown>).shelfPrices, shelfIds)
    const coverImage = isValidCoverRef((req.body as Record<string, unknown>).coverImage)
      ? ((req.body as Record<string, unknown>).coverImage as string)
      : undefined

    if (shelfIds.length === 0 || !title || !description) {
      res.status(400).json({ error: "title and description are required (categories sync from your specialties)" })
      return
    }

    const found = await resolveCategoryIds(shelfIds)
    if (found.length !== shelfIds.length) {
      res.status(400).json({ error: "Invalid categoryId" })
      return
    }

    // Phase 3 (2026-09): KYC verification is the only gate (mirrors listings).
    const provider = await prisma.user.findUnique({
      where: { id: userId },
      select: { kycStatus: true },
    })
    if (!provider || provider.kycStatus !== "VERIFIED") {
      res.status(403).json({ error: "ID verification must be approved before posting services", code: "KYC_REQUIRED" })
      return
    }

    const service = await prisma.serviceListing.create({
      data: {
        userId,
        categoryId: shelfIds[0],
        title,
        description,
        price: price ? parseFloat(price) : undefined,
        currency: "KES",
        pricePeriod: pricePeriod || "TOTAL",
        shelfPrices: shelfPrices && shelfPrices.length > 0 ? shelfPrices : undefined,
        coverImage,
        location,
        city,
        region,
        images: images || [],
        tags: tags || [],
        status: "ACTIVE",
        moderationStatus: "APPROVED",
        reviewedAt: new Date(),
        extraCategories: {
          create: shelfIds.slice(1).map((id) => ({ categoryId: id })),
        },
      },
      include: {
        category: { select: { id: true, name: true, slug: true, icon: true } },
        extraCategories: {
          select: { category: { select: { id: true, name: true, slug: true, icon: true } } },
        },
      },
    })

    try { await invalidateCache("services", "services:*") } catch {}

    res.status(201).json({ service: withCategories(service as unknown as { category: unknown; extraCategories: { category: unknown }[] }) })
  } catch (error) {
    console.error("[SERVICES]", "Create error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.patch("/:id", authenticate, requireServiceProvider, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.userId
    const serviceId = String(req.params.id)

    const existing = await prisma.serviceListing.findUnique({ where: { id: serviceId } })
    if (!existing || (existing as unknown as { deletedAt: Date | null }).deletedAt) {
      res.status(404).json({ error: "Service listing not found" })
      return
    }
    if (existing.userId !== userId) {
      res.status(403).json({ error: "Not authorized to edit this service" })
      return
    }

    const { title, description, price, pricePeriod, location, city, region, images, tags } = req.body

    const data: Record<string, unknown> = {}
    const shelvesTouched = (req.body as Record<string, unknown>).categoryId !== undefined || (req.body as Record<string, unknown>).categoryIds !== undefined
    // Single-listing plan: shelves sync from the business profile. Manual moves
    // are rejected; keeping the exact same set is a no-op (grandfathered).
    // Shelves never change via PATCH anymore (profile sync owns them).
    let currentSet: string[] = []
    {
      const current = await prisma.serviceListingCategory.findMany({
        where: { serviceListingId: serviceId },
        select: { categoryId: true },
      })
      currentSet = [existing.categoryId, ...current.map((c) => c.categoryId)].sort()
    }
    if (shelvesTouched) {
      const attempted = normalizeCategoryIds(req.body as Record<string, unknown>)
      if (JSON.stringify([...attempted].sort()) !== JSON.stringify(currentSet)) {
        res.status(403).json({ error: "Categories are synced from your business profile specialties. Update your specialties there instead.", code: SHELVES_SYNCED_CODE })
        return
      }
    }
    if (title !== undefined) data.title = title
    if (description !== undefined) data.description = description
    // Price is optional: empty clears it (null). Currency is always KES.
    if (price !== undefined) data.price = price ? parseFloat(price as string) : null
    data.currency = "KES"
    if (pricePeriod !== undefined) data.pricePeriod = pricePeriod
    if ((req.body as Record<string, unknown>).shelfPrices !== undefined) {
      // Validate per-shelf prices against the stored shelves (profile sync
      // owns shelf membership; PATCH only edits prices within them).
      let shelvesForPrices = currentSet
      if (shelvesForPrices.length === 0) {
        const current = await prisma.serviceListingCategory.findMany({
          where: { serviceListingId: serviceId },
          select: { categoryId: true },
        })
        shelvesForPrices = [existing.categoryId, ...current.map((c) => c.categoryId)]
      }
      data.shelfPrices = sanitizeShelfPrices((req.body as Record<string, unknown>).shelfPrices, shelvesForPrices) ?? []
    }
    if ((req.body as Record<string, unknown>).coverImage !== undefined) {
      data.coverImage = isValidCoverRef((req.body as Record<string, unknown>).coverImage)
        ? ((req.body as Record<string, unknown>).coverImage as string)
        : null
    }
    if (location !== undefined) data.location = location
    if (city !== undefined) data.city = city
    if (region !== undefined) data.region = region
    if (images !== undefined) data.images = images
    if (tags !== undefined) data.tags = tags

    // Edits stay live: do not reset moderationStatus to PENDING_REVIEW.
    // Admins can still REJECT/takedown via PATCH /api/admin/services/:id/moderate.
    // Shelves are owned by profile sync — PATCH never rewrites them.
    const service = await prisma.$transaction(async (tx) => {
      await tx.serviceListing.update({
        where: { id: serviceId },
        data,
      })
      return tx.serviceListing.findUnique({
        where: { id: serviceId },
        include: {
          category: { select: { id: true, name: true, slug: true, icon: true } },
          extraCategories: {
            select: { category: { select: { id: true, name: true, slug: true, icon: true } } },
          },
        },
      })
    })

    try { await invalidateCache("services", "services:*") } catch {}

    res.json({ service: withCategories(service as unknown as { category: unknown; extraCategories: { category: unknown }[] }) })
  } catch (error) {
    console.error("[SERVICES]", "Update error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.delete("/:id", authenticate, requireServiceProvider, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.userId
    const serviceId = String(req.params.id)

    const existing = await prisma.serviceListing.findUnique({ where: { id: serviceId } })
    if (!existing || (existing as unknown as { deletedAt: Date | null }).deletedAt) {
      res.status(404).json({ error: "Service listing not found" })
      return
    }
    if (existing.userId !== userId) {
      res.status(403).json({ error: "Not authorized to delete this service" })
      return
    }

    // Soft-delete: day 0 of the 3-day recycle bin. Permanent purge via POST /:id/purge.
    await prisma.serviceListing.update({ where: { id: serviceId }, data: { deletedAt: new Date() } })
    try { await invalidateCache("services", "services:*") } catch {}

    res.json({ success: true })
  } catch (error) {
    console.error("[SERVICES]", "Delete error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

router.post("/:id/restore", authenticate, requireServiceProvider, async (req: Request, res: Response) => {
  try {
    const userId = req.user!.userId
    const serviceId = String(req.params.id)

    const existing = await prisma.serviceListing.findUnique({ where: { id: serviceId } })
    if (!existing || !(existing as unknown as { deletedAt: Date | null }).deletedAt) {
      res.status(404).json({ error: "Deleted service listing not found" })
      return
    }
    if (existing.userId !== userId) {
      res.status(403).json({ error: "Not authorized to restore this service" })
      return
    }
    if ((await countActiveServiceListings(userId)) >= 1) {
      res.status(409).json({ error: "You already have an active service listing. Delete it before restoring another.", code: SINGLE_LISTING_LIMIT_CODE })
      return
    }

    await prisma.serviceListing.update({ where: { id: serviceId }, data: { deletedAt: null } })
    try { await invalidateCache("services", "services:*") } catch {}

    res.json({ success: true })
  } catch (error) {
    console.error("[SERVICES]", "Restore error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

// POST /api/services/:id/purge — permanent, irreversible delete. Requires a
// prior soft-delete (3-day recycle bin) + exact-title confirmation. Wipes
// SERVICE_LISTING reviews, files, caches. Writes one minimal SERVICE_PURGE
// tombstone (no PII/details).
router.post("/:id/purge", authenticate, requireServiceProvider, rateLimitMiddleware({ max: 5, windowMs: 60 * 60 * 1000, name: "service-purge" }), async (req: Request, res: Response) => {
  try {
    const userId = req.user!.userId
    const serviceId = String(req.params.id)
    const confirmTitle = (req.body as Record<string, unknown>)?.confirmTitle

    const existing = await prisma.serviceListing.findUnique({ where: { id: serviceId } })
    if (!existing) {
      res.status(404).json({ error: "Service listing not found" })
      return
    }
    if (!(existing as unknown as { deletedAt: Date | null }).deletedAt) {
      res.status(400).json({ error: "Listing must be deleted first — it enters a 3-day recycle bin before permanent purge" })
      return
    }
    if (existing.userId !== userId) {
      res.status(403).json({ error: "Not authorized to permanently delete this service" })
      return
    }
    if (typeof confirmTitle !== "string" || confirmTitle !== existing.title) {
      res.status(400).json({ error: "confirmTitle must exactly match the listing title" })
      return
    }

    const images = (Array.isArray(existing.images) ? (existing.images as unknown as string[]) : []) || []

    await prisma.$transaction(async (tx) => {
      await tx.review.deleteMany({ where: { targetType: "SERVICE_LISTING", targetId: serviceId } })
      await tx.serviceListing.delete({ where: { id: serviceId } })
      await tx.auditLog.create({
        data: {
          action: "SERVICE_PURGE",
          entityType: "SERVICE_LISTING",
          entityId: serviceId,
          newData: {
            titleHash: crypto.createHash("sha256").update(existing.title).digest("hex"),
            imageCount: images.length,
            purgedBy: userId,
          } as unknown as Prisma.InputJsonValue,
          ipAddress: req.ip || null,
          userId,
        },
      })
    })

    try {
      const urls = Array.from(new Set(images.filter((u): u is string => typeof u === "string")))
      for (const url of urls) {
        try { await unlinkServiceFileIfOrphan(url, serviceId) } catch {}
      }
    } catch {}
    try { await invalidateCache("services", "services:*") } catch {}

    try {
      await prisma.notification.create({
        data: {
          userId,
          type: "SYSTEM",
          title: "Service permanently deleted",
          message: `"${existing.title}" was permanently deleted. This cannot be undone. Backup copies expire with retention.`,
          link: "/dashboard/services",
        },
      })
    } catch (error) {
      console.error("[SERVICES]", "Purge notification error:", error instanceof Error ? error.message : error)
    }

    res.json({ success: true })
  } catch (error) {
    console.error("[SERVICES]", "Purge error:", error instanceof Error ? error.message : error)
    res.status(500).json({ error: "Internal server error" })
  }
})

export default router
