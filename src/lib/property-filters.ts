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
}

export function buildPropertyWhere(f: PropertyListFilter): Record<string, unknown> {
  const where: Record<string, unknown> = {
    deletedAt: null,
  }

  if (f.search) {
    where.OR = [
      { title: { contains: f.search, mode: "insensitive" } },
      { description: { contains: f.search, mode: "insensitive" } },
      { city: { contains: f.search, mode: "insensitive" } },
      { region: { contains: f.search, mode: "insensitive" } },
    ]
  }
  if (f.type) {
    where.propertyType = f.type
  }
  if (f.purpose) where.listingPurpose = f.purpose
  if (f.city) where.city = { equals: f.city, mode: "insensitive" }
  if (f.agentId) where.agentId = f.agentId
  if (f.bedrooms) where.bedrooms = { gte: parseInt(f.bedrooms) }
  if (f.minPrice || f.maxPrice) {
    const priceFilter: Record<string, number> = {}
    if (f.minPrice) priceFilter.gte = parseFloat(f.minPrice)
    if (f.maxPrice) priceFilter.lte = parseFloat(f.maxPrice)
    where.price = priceFilter
  }

  return where
}
