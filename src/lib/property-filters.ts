/**
 * Pure query-builder for GET /api/properties (and /cities counts).
 *
 * Phase 3 (2026-09): LAND is no longer hidden anywhere — every browse,
 * filter, and count includes all property types unless `type=` narrows it
 * (or `agentId` scopes to one owner). The old default-exclusion was retired
 * as a visibility bug. No database access here — fully unit-testable (see
 * scripts/properties-filter.test.ts).
 */

export const PROPERTY_TYPE_VALUES = ["APARTMENT", "HOUSE", "LAND", "COMMERCIAL"] as const
export const LISTING_PURPOSE_VALUES = ["FOR_SALE", "FOR_RENT_LONG_TERM", "FOR_RENT_SHORT_TERM"] as const
export const SECTION_VALUES = ["PROPERTIES", "AIRBNB", "LAND"] as const
export const MODERATION_STATUS_VALUES = ["DRAFT", "PENDING_REVIEW", "APPROVED", "REJECTED", "EXPIRED", "ARCHIVED"] as const

/** Remove NUL bytes: PostgreSQL rejects them in text and throws a database error. */
export function stripNul(value: unknown): string {
  return typeof value === "string" ? value.replace(/\u0000/g, "") : ""
}

export interface PropertyListFilter {
  search?: string
  type?: string
  purpose?: string
  section?: "PROPERTIES" | "AIRBNB" | "LAND"
  city?: string
  agentId?: string
  minPrice?: string
  maxPrice?: string
  bedrooms?: string
  minArea?: string
  maxArea?: string
  includeLand?: boolean
  unitType?: string
  hasMultipleUnits?: string
  /** Explicit slug allowlist (guest favorites batch fetch). */
  slugs?: string[]
  /** Restrict to listings with an UNEXPIRED paid-featured window. */
  featured?: boolean
  /** Bypass the status: AVAILABLE predicate (guest favorites, archive, admin). */
  includeNonAvailable?: boolean
  /** Clock injection for tests; defaults to now. Only consulted with `featured`. */
  now?: Date
}

/**
 * Paid-featured predicate. `featuredUntil` is stamped by the admin toggle
 * (routes/admin/properties.ts) 30 days ahead, so `isFeatured` alone can stay
 * true on an expired row between sweeps — the `gte` bound is what actually
 * retires the placement and must never be dropped by callers.
 */
export function liveFeaturedWhere(now: Date): Record<string, unknown> {
  return { isFeatured: true, featuredUntil: { gte: now } }
}

export function buildPropertyWhere(f: PropertyListFilter): Record<string, unknown> {
  const where: Record<string, unknown> = {
    deletedAt: null,
    moderationStatus: "APPROVED",
    isPublished: true,
  }
  if (!f.includeNonAvailable) {
    where.status = "AVAILABLE"
  }
  const and: Record<string, unknown>[] = []

  if (f.featured) {
    Object.assign(where, liveFeaturedWhere(f.now ?? new Date()))
  }

  const slugs = (f.slugs || []).map(stripNul).filter(Boolean)
  if (slugs.length > 0) {
    where.slug = { in: slugs }
  }

  // PostgreSQL rejects NUL bytes in text, which made a malformed ?search= return 500.
  const search = stripNul(f.search).trim()
  if (search) {
    and.push({
      OR: [
        { title: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { city: { contains: search, mode: "insensitive" } },
        { region: { contains: search, mode: "insensitive" } },
      ],
    })
  }
  // Section discriminator: three mutually exclusive public catalogs.
  // PROPERTIES = sale + long-term rent on built structures (excludes LAND + short-term).
  // AIRBNB      = short-term stays on built structures (excludes LAND + sale/long-term).
  // LAND        = plots only (excludes built structures + short-term).
  // Explicit ?type= / ?purpose= narrow further within the section.
  const section = stripNul(f.section)
  if (section === "PROPERTIES") {
    where.propertyType = { in: ["APARTMENT", "HOUSE", "COMMERCIAL"] }
    where.listingPurpose = { in: ["FOR_SALE", "FOR_RENT_LONG_TERM"] }
  } else if (section === "AIRBNB") {
    where.listingPurpose = { in: ["FOR_RENT_SHORT_TERM"] }
    where.propertyType = { in: ["APARTMENT", "HOUSE", "COMMERCIAL"] }
  } else if (section === "LAND") {
    where.propertyType = { in: ["LAND"] }
  }

  const type = stripNul(f.type).toUpperCase()
  if (type && (PROPERTY_TYPE_VALUES as readonly string[]).includes(type)) {
    // ?type= narrows within the section; if section already fixed propertyType
    // to a single value, an incompatible ?type= yields zero results (correct).
    if (where.propertyType && typeof where.propertyType !== "string") {
      const arr = where.propertyType as { in: string[] }
      if (arr.in.includes(type)) where.propertyType = type
      else where.propertyType = { in: [] }
    } else {
      where.propertyType = type
    }
  }
  const purpose = stripNul(f.purpose).toUpperCase()
  if (purpose && (LISTING_PURPOSE_VALUES as readonly string[]).includes(purpose)) {
    if (where.listingPurpose && typeof where.listingPurpose !== "string") {
      const arr = where.listingPurpose as { in: string[] }
      if (arr.in.includes(purpose)) where.listingPurpose = purpose
      else where.listingPurpose = { in: [] }
    } else {
      where.listingPurpose = purpose
    }
  }
  const city = stripNul(f.city)
  if (city) where.city = { equals: city, mode: "insensitive" }
  const agentId = stripNul(f.agentId)
  if (agentId) where.agentId = agentId
  if (f.hasMultipleUnits === "1" || f.hasMultipleUnits === "true") where.hasMultipleUnits = true
  if (f.hasMultipleUnits === "0" || f.hasMultipleUnits === "false") where.hasMultipleUnits = false
  const unitType = stripNul(f.unitType)
  const minBeds = parseInt(stripNul(f.bedrooms), 10)
  if (unitType) {
    and.push(
      Number.isFinite(minBeds)
        ? { units: { some: { configuration: unitType, bedrooms: { gte: minBeds } } } }
        : { units: { some: { configuration: unitType } } },
    )
  } else if (f.bedrooms && Number.isFinite(minBeds)) {
    and.push({
      OR: [
        { bedrooms: { gte: minBeds } },
        { units: { some: { bedrooms: { gte: minBeds } } } },
      ],
    })
  }
  // Never pass NaN/Infinity to Prisma: it throws a validation error (HTTP 500).
  const areaFilter: Record<string, number> = {}
  const minArea = f.minArea ? Number(stripNul(f.minArea)) : NaN
  const maxArea = f.maxArea ? Number(stripNul(f.maxArea)) : NaN
  if (Number.isFinite(minArea)) areaFilter.gte = minArea
  if (Number.isFinite(maxArea)) areaFilter.lte = maxArea
  if (Object.keys(areaFilter).length > 0) {
    and.push({
      OR: [
        { area: areaFilter },
        { units: { some: { area: areaFilter } } },
      ],
    })
  }
  const priceFilter: Record<string, number> = {}
  const minPrice = f.minPrice ? Number(stripNul(f.minPrice)) : NaN
  const maxPrice = f.maxPrice ? Number(stripNul(f.maxPrice)) : NaN
  if (Number.isFinite(minPrice)) priceFilter.gte = minPrice
  if (Number.isFinite(maxPrice)) priceFilter.lte = maxPrice
  if (Object.keys(priceFilter).length > 0) {
    and.push({
      OR: [
        { price: priceFilter },
        { units: { some: { price: priceFilter } } },
      ],
    })
  }
  if (and.length > 0) where.AND = and

  return where
}
