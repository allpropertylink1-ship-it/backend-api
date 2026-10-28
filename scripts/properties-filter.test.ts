/**
 * Property-listing filter tests: pure where-clause logic for
 * GET /api/properties (Phase 3: LAND exclusion retired — every type shows
 * everywhere unless ?type= narrows it. Release B: public reads gate on
 * moderation — deletedAt + moderationStatus APPROVED + isPublished — so
 * admin rejection/expiry actually unpublishes).
 *
 * No database, no Express boot — imports only the pure builder from
 * src/lib/property-filters. Run with: npx tsx scripts/properties-filter.test.ts
 */

import assert from "node:assert/strict"
import { buildPropertyWhere, liveFeaturedWhere } from "../src/lib/property-filters"

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`PASS  ${name}`)
}

// 1. Bare default query includes every type (no LAND exclusion) and is
// pinned to the published moderation predicate.
check("default query includes all types + moderation gate", () => {
  assert.deepEqual(buildPropertyWhere({}), {
    deletedAt: null,
    moderationStatus: "APPROVED",
    isPublished: true,
  })
})

// 2. Explicit type=LAND returns only land.
check("type=LAND selects land only", () => {
  const where = buildPropertyWhere({ type: "LAND" })
  assert.equal(where.propertyType, "LAND")
})

// 3. Explicit non-land type is untouched.
check("type=HOUSE selects houses", () => {
  const where = buildPropertyWhere({ type: "HOUSE" })
  assert.equal(where.propertyType, "HOUSE")
})

// 4. Agent-scoped queries keep all types.
check("agentId scope keeps all types", () => {
  const where = buildPropertyWhere({ agentId: "agent-123" })
  assert.ok(!("propertyType" in where))
  assert.equal(where.agentId, "agent-123")
})

// 5. Text search spans all types and builds OR (inside AND).
check("search spans all types and builds OR", () => {
  const where = buildPropertyWhere({ search: "gated" })
  assert.ok(!("propertyType" in where))
  const and = where.AND as Record<string, unknown>[]
  assert.ok(Array.isArray(and))
  const searchClause = and[0].OR as unknown[]
  assert.equal(searchClause.length, 4)
})

// 6. includeLand is a harmless no-op (everything already included).
check("includeLand keeps all types", () => {
  const where = buildPropertyWhere({ includeLand: true })
  assert.ok(!("propertyType" in where))
})

// 7. Other filters compose with no exclusion (bedrooms/price match
// headline OR any unit so mixed buildings are found).
check("purpose/city/bedrooms/price compose with no exclusion", () => {
  const where = buildPropertyWhere({
    purpose: "FOR_SALE",
    city: "Nairobi",
    bedrooms: "3",
    minPrice: "1000000",
    maxPrice: "5000000",
  })
  assert.ok(!("propertyType" in where))
  assert.equal(where.listingPurpose, "FOR_SALE")
  assert.deepEqual(where.city, { equals: "Nairobi", mode: "insensitive" })
  const and = where.AND as Record<string, unknown>[]
  assert.ok(Array.isArray(and) && and.length === 2)
  const bedsOr = (and[0] as Record<string, unknown[]>).OR as Record<string, unknown>[]
  assert.ok(bedsOr.some((c) => "bedrooms" in c))
  assert.ok(bedsOr.some((c) => "units" in c))
  const priceOr = (and[1] as Record<string, unknown[]>).OR as Record<string, unknown>[]
  assert.ok(priceOr.some((c) => "price" in c))
  assert.ok(priceOr.some((c) => "units" in c))
})

// 8. Explicit type + other filters: type passes straight through.
check("explicit type passes through with other filters", () => {
  const where = buildPropertyWhere({ type: "LAND", city: "Nakuru" })
  assert.equal(where.propertyType, "LAND")
  assert.deepEqual(where.city, { equals: "Nakuru", mode: "insensitive" })
})

// 9. Unit-scoped queries constrain units without hiding headline matches.
check("unitType scopes to matching configurations", () => {
  const where = buildPropertyWhere({ unitType: "1_BEDROOM" })
  const and = where.AND as Record<string, unknown>[]
  assert.ok(and.some((c) => "units" in c))
})

check("unitType + bedrooms constrain the same unit", () => {
  const where = buildPropertyWhere({ unitType: "STUDIO", bedrooms: "1" })
  const and = where.AND as Record<string, unknown>[]
  const unitClause = and.find((c) => "units" in c) as Record<string, { some: Record<string, unknown> }>
  assert.deepEqual(unitClause.units.some.configuration, "STUDIO")
  assert.deepEqual(unitClause.units.some.bedrooms, { gte: 1 })
})

check("hasMultipleUnits flag passes through", () => {
  assert.equal(buildPropertyWhere({ hasMultipleUnits: "1" }).hasMultipleUnits, true)
  assert.equal(buildPropertyWhere({ hasMultipleUnits: "0" }).hasMultipleUnits, false)
})

// 10. Guest-favorites batch fetch: slugs allowlist pins where.slug to the set.
check("slugs allowlist scopes to the explicit slug set", () => {
  const where = buildPropertyWhere({ slugs: ["nairobi-house-a", "nakuru-land-b"] })
  assert.deepEqual(where.slug, { in: ["nairobi-house-a", "nakuru-land-b"] })
})

check("slugs composes with other filters", () => {
  const where = buildPropertyWhere({ slugs: ["x"], type: "LAND" })
  assert.deepEqual(where.slug, { in: ["x"] })
  assert.equal(where.propertyType, "LAND")
})

check("empty slugs leaves the where untouched", () => {
  const where = buildPropertyWhere({ slugs: [] })
  assert.deepEqual(where, { deletedAt: null, moderationStatus: "APPROVED", isPublished: true })
})

check("featured absent leaves the where untouched", () => {
  const where = buildPropertyWhere({})
  assert.ok(!("isFeatured" in where))
  assert.ok(!("featuredUntil" in where))
})

// 11. Paid-featured placement. The `featuredUntil: { gte }` bound is the whole
// point — `isFeatured` alone stays true on an expired row until the sweep
// clears it, so a predicate without the bound would keep promoting dead
// placements. Assert the shape, not just the flag.
check("featured pins isFeatured AND an unexpired featuredUntil bound", () => {
  const now = new Date("2026-10-28T12:00:00.000Z")
  const where = buildPropertyWhere({ featured: true, now })
  assert.equal(where.isFeatured, true)
  assert.deepEqual(where.featuredUntil, { gte: now })
})

check("featured composes with type and the moderation gate", () => {
  const now = new Date("2026-10-28T12:00:00.000Z")
  const where = buildPropertyWhere({ featured: true, type: "APARTMENT", now })
  assert.equal(where.propertyType, "APARTMENT")
  assert.equal(where.isFeatured, true)
  assert.deepEqual(where.featuredUntil, { gte: now })
  assert.equal(where.deletedAt, null)
  assert.equal(where.moderationStatus, "APPROVED")
  assert.equal(where.isPublished, true)
})

check("featured defaults to the live clock when none is injected", () => {
  const before = Date.now()
  const where = buildPropertyWhere({ featured: true })
  const bound = (where.featuredUntil as { gte: Date }).gte
  assert.ok(bound instanceof Date)
  assert.ok(bound.getTime() >= before - 1000)
})

check("liveFeaturedWhere keeps the gte bound (never a bare equality)", () => {
  const now = new Date("2026-10-28T12:00:00.000Z")
  assert.deepEqual(liveFeaturedWhere(now), { isFeatured: true, featuredUntil: { gte: now } })
})

console.log(`\nAll property-filter scenarios passed (${passed})`)
