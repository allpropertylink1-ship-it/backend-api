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
  city?: string
  agentId?: string
  minPrice?: string
  maxPrice?: string
  bedrooms?: string
  includeLand?: boolean
  unitType?: string
  hasMultipleUnits?: string
  /** Explicit slug allowlist (guest favorites batch fetch). */
  slugs?: string[]
  /** Restrict to listings with an UNEXPIRED paid-featured window. */
  featured?: boolean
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
  if (f.type) {
    where.propertyType = f.type
  }
  if (f.purpose) where.listingPurpose = f.purpose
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
