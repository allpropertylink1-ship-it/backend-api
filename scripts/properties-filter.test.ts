/**
 * Property-listing filter tests: pure where-clause logic for
 * GET /api/properties (land-section split).
 *
 * No database, no Express boot — imports only the pure builder from
 * src/lib/property-filters. Run with: npx tsx scripts/properties-filter.test.ts
 */

import assert from "node:assert/strict"
import { buildPropertyWhere } from "../src/lib/property-filters"

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`PASS  ${name}`)
}

// 1. Bare default query excludes LAND (land lives at /land).
check("default query excludes LAND", () => {
  assert.deepEqual(buildPropertyWhere({}), {
    deletedAt: null,
    propertyType: { not: "LAND" },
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

// 4. Agent-scoped queries (dashboards, similar-rail) keep all types.
check("agentId scope bypasses the LAND exclusion", () => {
  const where = buildPropertyWhere({ agentId: "agent-123" })
  assert.ok(!("propertyType" in where))
  assert.equal(where.agentId, "agent-123")
})

// 5. Text search spans all types (site search still finds land).
check("search bypasses the LAND exclusion and builds OR", () => {
  const where = buildPropertyWhere({ search: "gated" })
  assert.ok(!("propertyType" in where))
  assert.ok(Array.isArray(where.OR))
  assert.equal((where.OR as unknown[]).length, 4)
})

// 6. Explicit opt-in (browse ALL tab) keeps all types.
check("includeLand bypasses the LAND exclusion", () => {
  const where = buildPropertyWhere({ includeLand: true })
  assert.ok(!("propertyType" in where))
})

// 7. Other filters compose with the exclusion.
check("purpose/city/bedrooms/price compose with the exclusion", () => {
  const where = buildPropertyWhere({
    purpose: "FOR_SALE",
    city: "Nairobi",
    bedrooms: "3",
    minPrice: "1000000",
    maxPrice: "5000000",
  })
  assert.deepEqual(where.propertyType, { not: "LAND" })
  assert.equal(where.listingPurpose, "FOR_SALE")
  assert.deepEqual(where.city, { equals: "Nairobi", mode: "insensitive" })
  assert.deepEqual(where.bedrooms, { gte: 3 })
  assert.deepEqual(where.price, { gte: 1000000, lte: 5000000 })
})

// 8. Explicit type + other filters: no exclusion key leaks in.
check("explicit type never carries the exclusion", () => {
  const where = buildPropertyWhere({ type: "LAND", city: "Nakuru" })
  assert.equal(where.propertyType, "LAND")
  assert.deepEqual(where.city, { equals: "Nakuru", mode: "insensitive" })
})

console.log(`\nAll property-filter scenarios passed (${passed})`)
