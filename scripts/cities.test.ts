/**
 * City-chip cleaning tests: pure normalize/filter/merge logic for
 * GET /api/properties/cities (see src/lib/cities.ts).
 *
 * No database, no Express boot. Run with: npx tsx scripts/cities.test.ts
 */

import assert from "node:assert/strict"
import { cleanCityCounts } from "../src/lib/cities"

let passed = 0
function check(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`PASS  ${name}`)
}

// 1. Case duplicates merge, counts sum, largest-contributor casing wins.
check("merges case duplicates with summed counts", () => {
  const out = cleanCityCounts([
    { city: "Nairobi", count: 814 },
    { city: "NAIROBI", count: 6 },
    { city: "nairobi ", count: 2 },
  ])
  assert.deepEqual(out, [{ city: "Nairobi", count: 822 }])
})

// 2. Plot-size / bedroom / address junk is dropped.
check("drops acre, bedroom, road and comma junk", () => {
  const out = cleanCityCounts([
    { city: "Mombasa", count: 20 },
    { city: "Mombasa 2.70 acre", count: 1 },
    { city: "2 Bedrooms", count: 2 },
    { city: "2 bedroom", count: 1 },
    { city: "Mombasa Road", count: 2 },
    { city: "Kenyatta road off Thika super highway", count: 1 },
    { city: "Kambirwa, Muranga", count: 4 },
    { city: "Solio Village 4,laikipia", count: 2 },
    { city: "Membley Estate, Ruiru", count: 2 },
  ])
  assert.deepEqual(out, [{ city: "Mombasa", count: 20 }])
})

// 3. "X County" folds into "X"; title-casing normalizes shout-case.
check("folds county suffix and title-cases", () => {
  const out = cleanCityCounts([
    { city: "Kiambu", count: 133 },
    { city: "Kiambu County", count: 6 },
    { city: "Kiambu county", count: 3 },
    { city: "kitengela", count: 1 },
    { city: "Kitengela", count: 36 },
  ])
  assert.deepEqual(out[0], { city: "Kiambu", count: 142 })
  assert.ok(out.some((c) => c.city === "Kitengela" && c.count === 37))
})

// 4. Real towns survive — incl. apostrophes, hyphens, multi-word names.
check("keeps real towns intact", () => {
  const out = cleanCityCounts([
    { city: "Ng'arua", count: 3 },
    { city: "Nyeri-Nanyuki Highway", count: 2 }, // highway -> dropped
    { city: "Nanyuki", count: 7 },
    { city: "Kinoo Ruaka", count: 3 },
  ])
  const names = out.map((c) => c.city)
  assert.ok(names.includes("Ng'arua"))
  assert.ok(names.includes("Nanyuki"))
  assert.ok(names.includes("Kinoo Ruaka"))
  assert.ok(!names.some((n) => /highway/i.test(n)))
})

// 5. Sorted desc by merged count.
check("sorts desc", () => {
  const out = cleanCityCounts([
    { city: "Lamu", count: 3 },
    { city: "Kisii", count: 121 },
    { city: "Eldoret", count: 14 },
  ])
  assert.deepEqual(
    out.map((c) => c.city),
    ["Kisii", "Eldoret", "Lamu"],
  )
})

// 6. Empty / garbage input never throws, never returns junk.
check("empty input returns empty", () => {
  assert.deepEqual(cleanCityCounts([]), [])
  assert.deepEqual(
    cleanCityCounts([
      { city: "", count: 5 },
      { city: "x", count: 5 },
      { city: "2 Bedrooms", count: 9 },
      { city: "Mombasa 2.70 acre", count: 4 },
    ]),
    [],
  )
})

console.log(`\n${passed} cities tests passed`)
