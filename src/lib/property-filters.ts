/**
 * Pure query-builder for GET /api/properties (and /cities counts).
 *
 * Phase 3 (2026-09): LAND is no longer hidden anywhere — every browse,
 * filter, and count includes all property types unless `type=` narrows it
 * (or `agentId` scopes to one owner). The old default-exclusion was retired
 * as a visibility bug. No database access here — fully unit-testable (see
 * scripts/properties-filter.test.ts).
 */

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

  if (f.slugs && f.slugs.length > 0) {
    where.slug = { in: f.slugs }
  }

  if (f.search) {
    and.push({
      OR: [
        { title: { contains: f.search, mode: "insensitive" } },
        { description: { contains: f.search, mode: "insensitive" } },
        { city: { contains: f.search, mode: "insensitive" } },
        { region: { contains: f.search, mode: "insensitive" } },
      ],
    })
  }
  // Section discriminator: three mutually exclusive public catalogs.
  // PROPERTIES = sale + long-term rent on built structures (excludes LAND + short-term).
  // AIRBNB      = short-term stays on built structures (excludes LAND + sale/long-term).
  // LAND        = plots only (excludes built structures + short-term).
  // Explicit ?type= / ?purpose= narrow further within the section.
  if (f.section === "PROPERTIES") {
    where.propertyType = { in: ["APARTMENT", "HOUSE", "COMMERCIAL"] }
    where.listingPurpose = { in: ["FOR_SALE", "FOR_RENT_LONG_TERM"] }
  } else if (f.section === "AIRBNB") {
    where.listingPurpose = { in: ["FOR_RENT_SHORT_TERM"] }
    where.propertyType = { in: ["APARTMENT", "HOUSE", "COMMERCIAL"] }
  } else if (f.section === "LAND") {
    where.propertyType = { in: ["LAND"] }
  }

  if (f.type) {
    // ?type= narrows within the section; if section already fixed propertyType
    // to a single value, an incompatible ?type= yields zero results (correct).
    if (where.propertyType && typeof where.propertyType !== "string") {
      const arr = where.propertyType as { in: string[] }
      if (arr.in.includes(f.type)) where.propertyType = f.type
      else where.propertyType = { in: [] }
    } else {
      where.propertyType = f.type
    }
  }
  if (f.purpose) {
    if (where.listingPurpose && typeof where.listingPurpose !== "string") {
      const arr = where.listingPurpose as { in: string[] }
      if (arr.in.includes(f.purpose)) where.listingPurpose = f.purpose
      else where.listingPurpose = { in: [] }
    } else {
      where.listingPurpose = f.purpose
    }
  }
  if (f.city) where.city = { equals: f.city, mode: "insensitive" }
  if (f.agentId) where.agentId = f.agentId
  if (f.hasMultipleUnits === "1" || f.hasMultipleUnits === "true") where.hasMultipleUnits = true
  if (f.hasMultipleUnits === "0" || f.hasMultipleUnits === "false") where.hasMultipleUnits = false
  if (f.unitType) {
    and.push(
      f.bedrooms
        ? { units: { some: { configuration: f.unitType, bedrooms: { gte: parseInt(f.bedrooms) } } } }
        : { units: { some: { configuration: f.unitType } } },
    )
  } else if (f.bedrooms) {
    const minBeds = parseInt(f.bedrooms)
    and.push({
      OR: [
        { bedrooms: { gte: minBeds } },
        { units: { some: { bedrooms: { gte: minBeds } } } },
      ],
    })
  }
  if (f.minArea || f.maxArea) {
    const areaFilter: Record<string, number> = {}
    if (f.minArea) areaFilter.gte = parseFloat(f.minArea)
    if (f.maxArea) areaFilter.lte = parseFloat(f.maxArea)
    and.push({
      OR: [
        { area: areaFilter },
        { units: { some: { area: areaFilter } } },
      ],
    })
  }
  if (f.minPrice || f.maxPrice) {
    const priceFilter: Record<string, number> = {}
    if (f.minPrice) priceFilter.gte = parseFloat(f.minPrice)
    if (f.maxPrice) priceFilter.lte = parseFloat(f.maxPrice)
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
