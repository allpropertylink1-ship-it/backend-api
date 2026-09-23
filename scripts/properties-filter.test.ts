/**
 * Property-listing filter tests: pure where-clause logic for
 * GET /api/properties (Phase 3: LAND exclusion retired — every type shows
 * everywhere unless ?type= narrows it).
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

// 1. Bare default query includes every type (no LAND exclusion).
check("default query includes all types", () => {
  assert.deepEqual(buildPropertyWhere({}), {
    deletedAt: null,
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

// 5. Text search spans all types and builds OR.
check("search spans all types and builds OR", () => {
  const where = buildPropertyWhere({ search: "gated" })
  assert.ok(!("propertyType" in where))
  assert.ok(Array.isArray(where.OR))
  assert.equal((where.OR as unknown[]).length, 4)
})

// 6. includeLand is a harmless no-op (everything already included).
check("includeLand keeps all types", () => {
  const where = buildPropertyWhere({ includeLand: true })
  assert.ok(!("propertyType" in where))
})

// 7. Other filters compose with no exclusion.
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
  assert.deepEqual(where.bedrooms, { gte: 3 })
  assert.deepEqual(where.price, { gte: 1000000, lte: 5000000 })
})

// 8. Explicit type + other filters: type passes straight through.
check("explicit type passes through with other filters", () => {
  const where = buildPropertyWhere({ type: "LAND", city: "Nakuru" })
  assert.equal(where.propertyType, "LAND")
  assert.deepEqual(where.city, { equals: "Nakuru", mode: "insensitive" })
})

console.log(`\nAll property-filter scenarios passed (${passed})`)
