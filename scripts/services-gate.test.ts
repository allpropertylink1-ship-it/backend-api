/**
 * Services-gate tests: shelf clause, phone scrub, bot filter for
 * GET /api/services (see src/routes/services.ts).
 *
 * No database, no Express boot. Run with: npx tsx scripts/services-gate.test.ts
 */

import assert from "node:assert/strict"
import { buildShelfClause, scrubPhonesInText, isBotUserAgent } from "../src/routes/services"

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`PASS  ${name}`)
}

// 1. Shelf clause matches primary OR extra shelves, BOTH included.
check("FUNDI clause matches FUNDI + BOTH on primary or extras", () => {
  assert.deepEqual(buildShelfClause("FUNDI"), {
    OR: [
      { category: { type: { in: ["FUNDI", "BOTH"] } } },
      { extraCategories: { some: { category: { type: { in: ["FUNDI", "BOTH"] } } } } },
    ],
  })
})

check("SERVICE_PROVIDER clause mirrors FUNDI", () => {
  const clause = buildShelfClause("SERVICE_PROVIDER") as { OR: unknown[] }
  assert.equal(clause.OR.length, 2)
  assert.deepEqual((clause.OR[0] as { category: unknown }).category, { type: { in: ["SERVICE_PROVIDER", "BOTH"] } })
})

check("unknown/empty shelf returns null (no filtering)", () => {
  assert.equal(buildShelfClause(""), null)
  assert.equal(buildShelfClause("BOTH"), null)
  assert.equal(buildShelfClause("LAND"), null)
})

// 2. Phone scrub masks Kenyan formats, leaves prices alone.
check("scrubs +254 and 07xx numbers in prose", () => {
  assert.equal(
    scrubPhonesInText("Contact me at +254712345678 anytime"),
    "Contact me at [hidden — sign in to view] anytime"
  )
  assert.equal(
    scrubPhonesInText("Call 0712 345 678 or 0111-222-333"),
    "Call [hidden — sign in to view] or [hidden — sign in to view]"
  )
})

check("leaves prices and plain text untouched", () => {
  assert.equal(scrubPhonesInText("From KES 50,000 per month"), "From KES 50,000 per month")
  assert.equal(scrubPhonesInText("Professional plumbing services"), "Professional plumbing services")
  assert.equal(scrubPhonesInText("Plot 12, Block 4"), "Plot 12, Block 4")
})

// 3. Bot filter skips crawlers, counts humans.
check("flags crawlers and link previews", () => {
  assert.equal(isBotUserAgent("Googlebot/2.1"), true)
  assert.equal(isBotUserAgent("facebookexternalhit/1.1"), true)
  assert.equal(isBotUserAgent("WhatsApp/2.0"), true)
  assert.equal(isBotUserAgent(undefined), false)
})

check("counts real browsers", () => {
  assert.equal(
    isBotUserAgent("Mozilla/5.0 (Linux; Android 10) Chrome/120.0 Mobile Safari/537.36"),
    false
  )
})

console.log(`\nAll services-gate scenarios passed (${passed})`)
